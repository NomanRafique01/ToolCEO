# eBooks Tools

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [modules.json](file://modules.json)
- [backend/requirements.txt](file://backend/requirements.txt)
- [backend/tools/ebooks/router.py](file://backend/tools/ebooks/router.py)
- [backend/tools/ebooks/utils/calibre_engine.py](file://backend/tools/ebooks/utils/calibre_engine.py)
- [backend/tools/ebooks/utils/pdf_epub_engine.py](file://backend/tools/ebooks/utils/pdf_epub_engine.py)
- [frontend/scripts/ebooks.js](file://frontend/scripts/ebooks.js)
- [frontend/tools/ebooks/shared/ebook_base.js](file://frontend/tools/ebooks/shared/ebook_base.js)
- [frontend/tools/ebooks/pdf/pdf_epub.js](file://frontend/tools/ebooks/pdf/pdf_epub.js)
- [frontend/tools/ebooks/mobi/mobi_epub.js](file://frontend/tools/ebooks/mobi/mobi_epub.js)
- [frontend/tools/ebooks/txt/txt_pdf.js](file://frontend/tools/ebooks/txt/txt_pdf.js)
- [frontend/tools/ebooks/epub/epub_txt.js](file://frontend/tools/ebooks/epub/epub_txt.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Supported Format Matrix and Conversion Strategies](#supported-format-matrix-and-conversion-strategies)
6. [Quality Preservation and Format-Specific Considerations](#quality-preservation-and-format-specific-considerations)
7. [Practical Conversion Workflows](#practical-conversion-workflows)
8. [Modular Installation System](#modular-installation-system)
9. [Performance Characteristics](#performance-characteristics)
10. [Frontend-to-Backend Integration](#frontend-to-backend-integration)
11. [Dependency Analysis](#dependency-analysis)
12. [Troubleshooting Guide](#troubleshooting-guide)
13. [Conclusion](#conclusion)

## Introduction
This document explains the eBook conversion subsystem behind ToolCEO’s 42 eBook tools. It covers six-way conversion between PDF, EPUB, MOBI, AZW3, FB2, TXT, and RTF; the Calibre-backed conversion engine; the custom semantic PDF pipeline; quality preservation strategies; format-specific quirks; installation of heavy eBook dependencies; performance characteristics; and the relationship between the frontend eBook interface and the backend conversion service.

ToolCEO is an offline Windows application that runs a local FastAPI service on `127.0.0.1`. All conversions run locally with no uploads to remote servers. Heavy processing engines, including the eBook module, are downloaded on demand through the in-app Modules panel and cached for offline use.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
The eBook feature spans three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | Format cards, per-format conversion panels, file picking, SSE progress, download | `frontend/scripts/ebooks.js`, `frontend/tools/ebooks/shared/ebook_base.js`, per-format wrappers |
| Backend API | Job submission, validation, worker execution, progress streaming, result delivery | `backend/tools/ebooks/router.py` |
| Conversion Engine | Calibre integration, supported formats, fast paths, PDF→EPUB semantic conversion | `backend/tools/ebooks/utils/calibre_engine.py`, `backend/tools/ebooks/utils/pdf_epub_engine.py` |

```mermaid
graph TB
    FE_UI["Frontend eBook UI<br/>ebooks.js + ebook_base.js"] --> FE_API["FastAPI /api/ebooks/convert"]
    FE_API --> JOB_STORE["Job Store + Thread Pool"]
    JOB_STORE --> ROUTER["_run_job()"]
    ROUTER --> CALIBRE_ENGINE["calibre_engine.py"]
    CALIBRE_ENGINE --> CUSTOM_PDF["pdf_epub_engine.py<br/>PDF → EPUB/TXT fast path"]
    CALIBRE_ENGINE --> CALIBRE_BINARY["ebook-convert binary"]
    CALIBRE_BINARY --> OUTPUT["Target eBook File"]
```

**Diagram sources**
- [frontend/scripts/ebooks.js:1-120](file://frontend/scripts/ebooks.js#L1-L120)
- [frontend/tools/ebooks/shared/ebook_base.js:1-80](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L80)
- [backend/tools/ebooks/router.py:1-60](file://backend/tools/ebooks/router.py#L1-L60)
- [backend/tools/ebooks/utils/calibre_engine.py:1-60](file://backend/tools/ebooks/utils/calibre_engine.py#L1-L60)
- [backend/tools/ebooks/utils/pdf_epub_engine.py:1-40](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L40)

**Section sources**
- [frontend/scripts/ebooks.js:1-120](file://frontend/scripts/ebooks.js#L1-L120)
- [frontend/tools/ebooks/shared/ebook_base.js:1-80](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L80)
- [backend/tools/ebooks/router.py:1-60](file://backend/tools/ebooks/router.py#L1-L60)
- [backend/tools/ebooks/utils/calibre_engine.py:1-60](file://backend/tools/ebooks/utils/calibre_engine.py#L1-L60)
- [backend/tools/ebooks/utils/pdf_epub_engine.py:1-40](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L40)

## Core Components

### eBook Router
The router exposes one primary endpoint:

| Field | Description |
|---|---|
| Method | `POST` |
| Path | `/api/ebooks/convert` |
| Form fields | `file`, `target_format`, optional `output_filename` |
| Success response | HTTP 202 with `{ "job_id": "<uuid>" }` |
| Progress source | Server-Sent Events at `/api/progress/{job_id}` |
| Download source | `/api/download/{job_id}` after job state becomes done |

The router validates the source-target pair using the shared engine, writes uploaded bytes to a temporary directory under the eBook runtime root, launches the conversion, streams mapped progress, reads the output file, and stores the result in the job store. Temporary files are always cleaned up in a `finally` block.

**Section sources**
- [backend/tools/ebooks/router.py:1-60](file://backend/tools/ebooks/router.py#L1-L60)
- [backend/tools/ebooks/router.py:200-260](file://backend/tools/ebooks/router.py#L200-L260)

### Calibre Engine
The Calibre engine centralizes all Calibre-specific behavior:

- Binary resolution from platform tooling, bundled resources, or system PATH.
- Supported format matrix.
- Conversion runner with special fast paths.
- Progress parser for Calibre stdout.
- EPUB title repair and MOBI structural HTML fixes.
- PDF cover extraction helper.
- Environment isolation so Calibre temp/config/cache files stay inside the job directory.
- Cleanup utility for temporary paths.

It also defines `_SUPPORTED`, the authoritative mapping of each source format to its allowed target formats.

**Section sources**
- [backend/tools/ebooks/utils/calibre_engine.py:1-60](file://backend/tools/ebooks/utils/calibre_engine.py#L1-L60)
- [backend/tools/ebooks/utils/calibre_engine.py:100-180](file://backend/tools/ebooks/utils/calibre_engine.py#L100-L180)
- [backend/tools/ebooks/utils/calibre_engine.py:280-420](file://backend/tools/ebooks/utils/calibre_engine.py#L280-L420)

### Custom PDF Semantic Engine
The PDF→EPUB and PDF→TXT fast paths replace Calibre’s default PDF reader with a semantic pipeline that:

- Uses layout analysis and glyph-level styling information.
- Classifies text blocks into headings, paragraphs, list items, code blocks, tables, and images.
- Detects inline styles such as bold, italic, underline, strikethrough, subscript/superscript, and monospace fonts.
- Builds EPUB3 content with proper structure instead of flattening pages.
- Handles common PDF font encoding issues, ligature corruption, symbol glyphs, bullets, ordered lists, blockquotes, headers, footers, and rule lines.

For PDF→MOBI and PDF→AZW3, the engine first generates structured EPUB-like content and then invokes Calibre with Kindle-oriented options.

**Section sources**
- [backend/tools/ebooks/utils/pdf_epub_engine.py:1-40](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L40)
- [backend/tools/ebooks/utils/calibre_engine.py:300-520](file://backend/tools/ebooks/utils/calibre_engine.py#L300-L520)

### Frontend eBook Base
Every eBook conversion tool shares a base client that:

- Validates the selected file extension against the source format.
- Shows a scan phase, then a thumbnail preview for PDFs and a settings panel for other formats.
- Submits a multipart form to `/api/ebooks/convert`.
- Connects to an SSE progress stream.
- Maps backend states to frontend job state.
- Displays download controls after completion.
- Teardowns panel state when the user changes tools.

Per-format files like `pdf_epub.js`, `mobi_epub.js`, `txt_pdf.js`, and `epub_txt.js` are thin wrappers that only set the tool identifier.

**Section sources**
- [frontend/tools/ebooks/shared/ebook_base.js:1-120](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L120)
- [frontend/tools/ebooks/shared/ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)
- [frontend/tools/ebooks/pdf/pdf_epub.js:1-25](file://frontend/tools/ebooks/pdf/pdf_epub.js#L1-L25)
- [frontend/tools/ebooks/mobi/mobi_epub.js:1-25](file://frontend/tools/ebooks/mobi/mobi_epub.js#L1-L25)
- [frontend/tools/ebooks/txt/txt_pdf.js:1-25](file://frontend/tools/ebooks/txt/txt_pdf.js#L1-L25)
- [frontend/tools/ebooks/epub/epub_txt.js:1-25](file://frontend/tools/ebooks/epub/epub_txt.js#L1-L25)

## Architecture Overview

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend eBook UI"
    participant API as "FastAPI eBook Router"
    participant Worker as "Background Worker"
    participant Engine as "Calibre Engine"
    participant PDF as "Custom PDF Engine"
    participant Calibre as "ebook-convert"

    User->>FE: Select eBook file and target format
    FE->>API: POST /api/ebooks/convert
    API->>API: Validate formats
    API->>Worker: Submit conversion job
    Worker->>Engine: run_conversion(input, output, target)
    alt PDF → EPUB or PDF → TXT
        Engine->>PDF: convert_pdf_to_epub / convert_pdf_to_txt
        PDF-->>Engine: Semantic output
    else PDF → MOBI/AZW3
        Engine->>PDF: Generate semantic EPUB bridge
        Engine->>Calibre: ebook-convert with Kindle options
    else Other formats
        Engine->>Calibre: ebook-convert directly
    end
    Engine-->>Worker: Stream progress percentages
    Worker-->>API: Update job progress
    API-->>FE: SSE progress events
    Worker-->>API: Mark job done with output bytes
    API-->>FE: Done event with filename
    FE->>API: Download result
```

**Diagram sources**
- [backend/tools/ebooks/router.py:60-200](file://backend/tools/ebooks/router.py#L60-L200)
- [backend/tools/ebooks/utils/calibre_engine.py:280-602](file://backend/tools/ebooks/utils/calibre_engine.py#L280-L602)
- [backend/tools/ebooks/utils/pdf_epub_engine.py:1-40](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L40)
- [frontend/tools/ebooks/shared/ebook_base.js:240-371](file://frontend/tools/ebooks/shared/ebook_base.js#L240-L371)

## Supported Format Matrix and Conversion Strategies

### Format Matrix
Each source format maps to six target formats. The implementation uses lowercase keys without leading dots.

| Source | Allowed Targets | Primary Strategy |
|---|---|---|
| PDF | EPUB, MOBI, AZW3, FB2, TXT, RTF | Custom semantic engine for EPUB/TXT; semantic EPUB bridge plus Calibre for MOBI/AZW3; Calibre for others |
| EPUB | PDF, MOBI, AZW3, FB2, TXT, RTF | Calibre-based conversion |
| MOBI | PDF, EPUB, AZW3, FB2, TXT, RTF | Calibre-based conversion |
| AZW3 | PDF, EPUB, MOBI, FB2, TXT, RTF | Calibre-based conversion |
| FB2 | PDF, EPUB, MOBI, TXT, RTF, AZW3 | Calibre-based conversion |
| TXT | PDF, EPUB, MOBI, RTF, FB2, AZW3 | Lightweight EPUB bridge for EPUB; Calibre for other targets |
| RTF | PDF, EPUB, MOBI, TXT, FB2, AZW3 | Calibre-based conversion |

The source format is derived from the uploaded file’s extension. The target format comes from the selected tool card.

**Section sources**
- [backend/tools/ebooks/utils/calibre_engine.py:100-180](file://backend/tools/ebooks/utils/calibre_engine.py#L100-L180)
- [backend/tools/ebooks/router.py:220-260](file://backend/tools/ebooks/router.py#L220-L260)
- [frontend/scripts/ebooks.js:120-425](file://frontend/scripts/ebooks.js#L120-L425)

### Conversion Strategy Flowchart

```mermaid
flowchart TD
    Start(["Conversion Request"]) --> Parse["Parse input extension and target format"]
    Parse --> Validate{"Pair supported?"}
    Validate -->|No| Reject["Return 422 validation error"]
    Validate -->|Yes| PDF_EPUB{"PDF → EPUB?"}
    PDF_EPUB -->|Yes| PDF_Engine["Custom semantic PDF → EPUB engine"]
    PDF_EPUB -->|No| PDF_TXT{"PDF → TXT?"}
    PDF_TXT -->|Yes| PDF_TXT_Engine["Custom semantic PDF → TXT engine"]
    PDF_TXT -->|No| PDF_KINDLE{"PDF → MOBI or AZW3?"}
    PDF_KINDLE -->|Yes| Bridge["Generate semantic EPUB bridge + ebook-convert"]
    PDF_KINDLE -->|No| TXT_INPUT{"Input is TXT?"}
    TXT_INPUT -->|Yes| TXT_BRIDGE["Write minimal EPUB bridge if needed"]
    TXT_BRIDGE --> Calibre["Run ebook-convert"]
    TXT_INPUT -->|No| Calibre
    Calibre --> Stream["Stream progress"]
    PDF_Engine --> Finalize["Finalize job with output"]
    PDF_TXT_Engine --> Finalize
    Bridge --> Finalize
    Calibre --> Finalize
    Finalize --> End(["Download result"])
    Reject --> End
```

**Diagram sources**
- [backend/tools/ebooks/utils/calibre_engine.py:280-602](file://backend/tools/ebooks/utils/calibre_engine.py#L280-L602)
- [backend/tools/ebooks/router.py:220-260](file://backend/tools/ebooks/router.py#L220-L260)

## Quality Preservation and Format-Specific Considerations

### PDF Conversions
| Target | Considerations |
|---|---|
| EPUB | Custom semantic engine preserves headings, lists, tables, code blocks, inline styles, links, and images where available. A best-effort cover image is extracted from the first PDF page. |
| TXT | Custom engine avoids Calibre’s flattened token stream by reconstructing semantic blocks and rendering tables as ASCII-style grids. |
| MOBI / AZW3 | Uses semantic EPUB intermediate content plus Calibre with Kindle-oriented options such as `--output-profile kindle`. For MOBI, the engine adds the MOBI file type option. |
| FB2 / RTF | Handled by Calibre’s standard conversion path. Layout fidelity depends on how well Calibre interprets the source PDF. |

Typography and image handling in PDF→EPUB rely on layout analysis rather than simple text extraction. Tables are reconstructed from row/column geometry rather than raw text order. Code blocks are detected through monospace font heuristics.

**Section sources**
- [backend/tools/ebooks/utils/pdf_epub_engine.py:1-120](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L120)
- [backend/tools/ebooks/utils/calibre_engine.py:300-520](file://backend/tools/ebooks/utils/calibre_engine.py#L300-L520)

### EPUB Conversions
EPUB is treated as a rich reflowable container. Conversions to fixed-layout or device-specific formats can lose some CSS styling, custom fonts, or advanced navigation structures depending on Calibre’s interpretation. When converting EPUB to TXT, structural metadata such as table cells and nested lists is typically collapsed into linear plain text.

**Section sources**
- [backend/tools/ebooks/utils/calibre_engine.py:100-180](file://backend/tools/ebooks/utils/calibre_engine.py#L100-L180)

### MOBI and AZW3 Conversions
MOBI and AZW3 are Amazon-related formats. Legacy MOBI has limited CSS and scripting support compared to EPUB. AZW3 supports more modern eBook features but remains proprietary. Converting from these formats to EPUB can recover better reflowability, while converting EPUB to them may simplify or drop complex styling.

DRM is not handled by this conversion engine. DRM-protected books cannot be reliably converted because the underlying content is encrypted or restricted by the vendor. Users should only convert books they have the right to process.

**Section sources**
- [backend/tools/ebooks/utils/calibre_engine.py:300-520](file://backend/tools/ebooks/utils/calibre_engine.py#L300-L520)

### FB2, TXT, and RTF Conversions
FB2 is a fiction-oriented XML format popular in specific regions. TXT carries no formatting; conversions to structured formats infer structure from line breaks and spacing. RTF carries richer formatting than TXT but less semantic eBook structure than EPUB.

When building EPUB from TXT, the engine creates a minimal valid EPUB3 package with basic paragraph separation and a generated table of contents entry.

**Section sources**
- [backend/tools/ebooks/utils/calibre_engine.py:200-280](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L280)

### Table of Contents Preservation
- EPUB outputs include a navigation document when generated by the custom EPUB builder.
- Calibre-derived conversions preserve TOC information according to Calibre’s converter capabilities.
- PDF→MOBI/AZW3 explicitly disables inline TOC generation and treats the top-level chapter boundary, relying on Calibre’s profile-driven output.

**Section sources**
- [backend/tools/ebooks/utils/calibre_engine.py:200-280](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L280)
- [backend/tools/ebooks/utils/calibre_engine.py:380-460](file://backend/tools/ebooks/utils/calibre_engine.py#L380-L460)

### Font Embedding and CSS Styling
- PDF→EPUB uses semantic classification and inline style detection rather than embedding every original PDF font. Fonts are rendered through standard EPUB/CSS assumptions unless the source provides usable font metadata.
- EPUB→other formats may lose custom fonts if the target format does not support them.
- MOBI/AZW3 output is tuned for Kindle profiles, which can normalize fonts and reduce CSS complexity.

**Section sources**
- [backend/tools/ebooks/utils/pdf_epub_engine.py:40-120](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L40-L120)
- [backend/tools/ebooks/utils/calibre_engine.py:380-460](file://backend/tools/ebooks/utils/calibre_engine.py#L380-L460)

## Practical Conversion Workflows

### Convert a PDF Textbook to EPUB
Use this workflow when you want a reflowable eBook suitable for most e-readers.

1. Open the eBook tools section and select **PDF to EPUB**.
2. Drop or paste the PDF textbook file.
3. Optionally enter an output filename.
4. Submit the conversion.
5. Wait for the SSE progress bar to reach completion.
6. Download the resulting EPUB.

The backend uses the custom semantic PDF→EPUB engine, preserving headings, lists, tables, code blocks, and inline styles better than Calibre’s default PDF reader.

**Section sources**
- [frontend/tools/ebooks/pdf/pdf_epub.js:1-25](file://frontend/tools/ebooks/pdf/pdf_epub.js#L1-L25)
- [backend/tools/ebooks/utils/calibre_engine.py:300-380](file://backend/tools/ebooks/utils/calibre_engine.py#L300-L380)
- [backend/tools/ebooks/utils/pdf_epub_engine.py:1-40](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L40)

### Transform a MOBI Kindle Book to EPUB
Use this workflow when moving legacy Kindle books to devices that prefer EPUB.

1. Select **MOBI to EPUB**.
2. Load the `.mobi` file.
3. Submit the conversion.
4. Download the EPUB.

Calibre performs the conversion, and the engine applies post-processing for EPUB titles and repairs common MOBI extractor artifacts in generated HTML.

**Section sources**
- [frontend/tools/ebooks/mobi/mobi_epub.js:1-25](file://frontend/tools/ebooks/mobi/mobi_epub.js#L1-L25)
- [backend/tools/ebooks/utils/calibre_engine.py:280-360](file://backend/tools/ebooks/utils/calibre_engine.py#L280-L360)

### Extract Plain Text from Various eBook Formats
Use TXT targets when you need searchable or editable text.

- PDF → TXT: Best results come from the custom semantic engine, which reconstructs tables and avoids Calibre’s flattened token stream.
- EPUB/MOBI/AZW3/FB2/RTF → TXT: Calibre extracts readable text, but complex layouts and embedded objects may flatten into linear text.

**Section sources**
- [backend/tools/ebooks/utils/calibre_engine.py:340-420](file://backend/tools/ebooks/utils/calibre_engine.py#L340-L420)
- [backend/tools/ebooks/utils/calibre_engine.py:420-602](file://backend/tools/ebooks/utils/calibre_engine.py#L420-L602)

## Modular Installation System
Heavy eBook dependencies are delivered as a separate module. The module configuration declares the eBook module with its name, initial status, and download URL. The README documents the eBook module as a Calibre-based transformation module with approximately 281 MB download size.

```mermaid
flowchart TD
    ModuleConfig["modules.json<br/>ebook module"] --> Installer["In-app Modules Panel"]
    Installer --> Download["Download eBook Module"]
    Download --> Cache["Cache Locally"]
    Cache --> FirstUse["First Use of eBook Tool"]
    FirstUse --> Ready["Calibre Engine Available"]
```

**Diagram sources**
- [modules.json:1-29](file://modules.json#L1-L29)
- [README.md:120-180](file://README.md#L120-L180)

**Section sources**
- [modules.json:1-29](file://modules.json#L1-L29)
- [README.md:120-180](file://README.md#L120-L180)

## Performance Characteristics

### Job Lifecycle
- The frontend immediately submits the request and begins polling SSE progress.
- The backend returns HTTP 202 instantly.
- The worker thread writes the input file, starts conversion, streams progress, reads the output, and marks the job done.
- Temp directories are created under a writable eBook runtime root and cleaned up after success or failure.

### Progress Smoothing
Calibre emits sparse checkpoints. The router maps Calibre’s 0–100 percentage to a display range of 5–89 percent and uses a tweening thread to keep the progress bar moving. The tween ceiling is 89 percent, and tick intervals increase as the bar approaches the ceiling. When Calibre reports final completion, the display jumps to 95 percent before the job is marked done.

```mermaid
flowchart TD
    CalibrePct["Calibre percentage"] --> Map["Map 0-100 to 5-89"]
    Map --> Tween["Tween thread creeps toward 89"]
    Tween --> Checkpoint{"New checkpoint?"}
    Checkpoint -->|Yes| Snap["Snap to mapped value<br/>restart tween"]
    Checkpoint -->|No| Wait["Sleep with increasing interval"]
    Snap --> Checkpoint
    Wait --> Checkpoint
    Checkpoint --> Done{"Calibre finished?"}
    Done -->|Yes| Jump["Jump to 95%"]
    Done -->|No| Wait
    Jump --> Final["Job done → 100%"]
```

**Diagram sources**
- [backend/tools/ebooks/router.py:60-200](file://backend/tools/ebooks/router.py#L60-L200)

### Time Complexity
- PDF→EPUB and PDF→TXT: Complexity depends on PDF page count, number of text blocks, tables, images, and font decoding. The semantic engine is more expensive than direct Calibre conversion but produces higher-quality structured output.
- PDF→MOBI/AZW3: Two-stage work—semantic EPUB bridge generation followed by Calibre conversion.
- Other conversions: One Calibre invocation plus I/O for upload, temporary files, and output retrieval.

### Memory and Disk
- Input is read entirely into memory before being written to disk.
- Each job gets a temporary directory under the eBook runtime root.
- Calibre environment variables confine config, cache, and temp writes to the job directory when possible.

**Section sources**
- [backend/tools/ebooks/router.py:60-200](file://backend/tools/ebooks/router.py#L60-L200)
- [backend/tools/ebooks/utils/calibre_engine.py:120-200](file://backend/tools/ebooks/utils/calibre_engine.py#L120-L200)

## Frontend-to-Backend Integration

### UI Model
The frontend organizes eBook tools as:

- Top-level format cards: PDF, EPUB, MOBI, FB2, TXT, RTF, AZW3.
- Per-source conversion cards: one target format per card.
- Shared base logic for file validation, thumbnail preview, settings panel, submission, SSE progress, and download.
- Thin per-format wrappers that only set the tool ID.

### Submission Contract
| Component | Detail |
|---|---|
| Endpoint | `http://127.0.0.1:8765/api/ebooks/convert` |
| Content type | Multipart form data |
| Required fields | `file`, `target_format` |
| Optional field | `output_filename` |
| Response | JSON object containing `job_id` |
| Progress transport | EventSource/SSE |
| Error handling | Converts server detail messages into frontend error notifications |

```mermaid
sequenceDiagram
    participant Panel as "EBook Tool Panel"
    participant Base as "ebook_base.js"
    participant API as "/api/ebooks/convert"
    participant SSE as "/api/progress/{jobId}"
    participant Download as "/api/download/{jobId}"

    Panel->>Base: handleEbookFilePicked(file, toolId)
    Base->>Base: validate extension
    Base->>Base: show settings panel
    Base->>API: POST FormData
    API-->>Base: { job_id }
    Base->>SSE: EventSource(job_id)
    SSE-->>Base: { state, progress, filename }
    Base->>Base: update progress bar
    SSE-->>Base: state = done
    Base->>Download: fetch result
    Download-->>Base: file bytes
    Base->>Panel: show download control
```

**Diagram sources**
- [frontend/tools/ebooks/shared/ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)
- [backend/tools/ebooks/router.py:220-260](file://backend/tools/ebooks/router.py#L220-L260)

**Section sources**
- [frontend/scripts/ebooks.js:1-200](file://frontend/scripts/ebooks.js#L1-L200)
- [frontend/tools/ebooks/shared/ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)

## Dependency Analysis

```mermaid
graph LR
    EBOOKS_JS["frontend/scripts/ebooks.js"] --> EBOOK_BASE["frontend/tools/ebooks/shared/ebook_base.js"]
    PDF_EPUB_JS["frontend/tools/ebooks/pdf/pdf_epub.js"] --> EBOOK_BASE
    MOBI_EPUB_JS["frontend/tools/ebooks/mobi/mobi_epub.js"] --> EBOOK_BASE
    TXT_PDF_JS["frontend/tools/ebooks/txt/txt_pdf.js"] --> EBOOK_BASE
    EPUB_TXT_JS["frontend/tools/ebooks/epub/epub_txt.js"] --> EBOOK_BASE

    EBOOK_BASE --> ROUTER_PY["backend/tools/ebooks/router.py"]
    ROUTER_PY --> CALIBRE_ENGINE["backend/tools/ebooks/utils/calibre_engine.py"]
    CALIBRE_ENGINE --> PDF_ENGINE["backend/tools/ebooks/utils/pdf_epub_engine.py"]
    CALIBRE_ENGINE --> CALIBRE_BIN["ebook-convert binary"]
```

**Diagram sources**
- [frontend/scripts/ebooks.js:1-120](file://frontend/scripts/ebooks.js#L1-L120)
- [frontend/tools/ebooks/shared/ebook_base.js:1-80](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L80)
- [backend/tools/ebooks/router.py:1-60](file://backend/tools/ebooks/router.py#L1-L60)
- [backend/tools/ebooks/utils/calibre_engine.py:1-60](file://backend/tools/ebooks/utils/calibre_engine.py#L1-L60)
- [backend/tools/ebooks/utils/pdf_epub_engine.py:1-40](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L40)

### Python Dependencies
The backend requirements include PDF libraries (`PyMuPDF`, `pdfplumber`, `pikepdf`), OCR utilities (`pytesseract`, `Pillow`), document processing libraries, and web framework packages. These support both general document processing and the PDF-heavy eBook conversion path.

**Section sources**
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)

## Troubleshooting Guide

| Symptom | Likely Cause | Recommended Action |
|---|---|---|
| Invalid format error on submit | Unsupported source-target pair or wrong file extension | Verify the selected tool matches the file extension and check the supported matrix. |
| Conversion fails with missing binary | Calibre executable not found | Install the eBook module, ensure the bundled Calibre binary exists under `resources/calibre/<platform>/`, or install Calibre and make it available via PATH. |
| Progress freezes near the end | Calibre progress is sparse and the tween ceiling is 89% | Wait for the final jump to 95% and then 100%; this is intentional smoothing behavior. |
| Output file not created | Calibre conversion did not produce expected output | Check whether the input file is corrupted or DRM-protected; try a different target format. |
| Lost connection to backend | FastAPI service stopped or unreachable | Confirm the local backend is running on `127.0.0.1:8765`. |
| Permission errors during conversion | Calibre tried to write outside the job directory | Ensure the eBook runtime directory is writable; the engine attempts to confine Calibre writes to the job folder. |
| DRM-protected book cannot convert | Vendor protection prevents access to content | Remove DRM only where legally permitted; the engine does not bypass DRM. |

**Section sources**
- [backend/tools/ebooks/router.py:220-260](file://backend/tools/ebooks/router.py#L220-L260)
- [backend/tools/ebooks/utils/calibre_engine.py:120-200](file://backend/tools/ebooks/utils/calibre_engine.py#L120-L200)
- [backend/tools/ebooks/utils/calibre_engine.py:280-360](file://backend/tools/ebooks/utils/calibre_engine.py#L280-L360)
- [frontend/tools/ebooks/shared/ebook_base.js:280-371](file://frontend/tools/ebooks/shared/ebook_base.js#L280-L371)

## Conclusion
The ToolCEO eBook conversion system combines a clean frontend tool model with a robust backend pipeline. Calibre provides the broadest format coverage, while the custom semantic PDF engine improves typography, table structure, code formatting, and semantic headings for PDF→EPUB and PDF→TXT workflows. The modular installation keeps the base installer lean, and the SSE-driven job architecture delivers responsive progress even for large conversions.

For best results:
- Prefer PDF→EPUB for reflowable textbooks.
- Use MOBI/AZW3→EPUB for device migration.
- Use TXT targets for plain-text extraction, understanding that layout information will be reduced.
- Avoid DRM-protected files.
- Allow the progress bar to complete its intended smoothing behavior before assuming failure.
- Ensure the eBook module and Calibre binary are installed before running conversions.