# DOCX Converters

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/docx_convertor/engine.py)
- [router.py](file://backend/tools/documents/docx_convertor/router.py)
- [docx_convertor.js](file://frontend/tools/documents/docx_convertor/docx_convertor.js)
- [docx_pdf.js](file://frontend/tools/documents/docx_convertor/docx_pdf.js)
- [docx_html.js](file://frontend/tools/documents/docx_convertor/docx_html.js)
- [docx_md.js](file://frontend/tools/documents/docx_convertor/docx_md.js)
- [docx_txt.js](file://frontend/tools/documents/docx_convertor/docx_txt.js)
- [docx_epub.js](file://frontend/tools/documents/docx_convertor/docx_epub.js)
- [docx_odt.js](file://frontend/tools/documents/docx_convertor/docx_odt.js)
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
This document explains the DOCX conversion tools in ToolCEO. It covers all six supported output formats: PDF, HTML, Markdown, Text, EPUB, and ODT. For each target format, it describes the conversion engine behavior, formatting preservation characteristics, available frontend options, handling of Word-specific features such as styles, tables, images, headers/footers, page layouts, and embedded objects, and practical usage patterns. It also documents job-based batch submission behavior, performance considerations for large or complex documents, character encoding handling, known limitations, and troubleshooting guidance for common issues like font substitution, table formatting changes, image resolution differences, and metadata preservation.

ToolCEO’s DOCX conversion pipeline is split into a thin frontend that manages file selection, progress reporting, and download, and a backend router plus conversion engine that delegates to external tools: LibreOffice headless, Microsoft Word COM automation on Windows (PDF only), and Pandoc.

## Project Structure
The DOCX conversion feature follows a consistent pattern across the frontend and backend:

- Frontend tool wrappers define one entry per target format but delegate most UI logic to a shared converter module.
- The shared frontend module handles file validation, thumbnail display, settings panel creation, SSE progress polling, and result download.
- The backend defines FastAPI endpoints under `/api/docx/{target}/convert`.
- A conversion engine selects the appropriate external tool based on target format.

```mermaid
graph TB
  subgraph "Frontend"
    FPDF["docx_pdf.js"]
    FHTML["docx_html.js"]
    FMD["docx_md.js"]
    FTXT["docx_txt.js"]
    FEPUB["docx_epub.js"]
    FODT["docx_odt.js"]
    FSHARED["docx_convertor.js"]
  end

  subgraph "Backend"
    R["router.py<br/>FastAPI routes"]
    E["engine.py<br/>conversion engine"]
  end

  subgraph "External Tools"
    LO["LibreOffice headless"]
    WCOM["Microsoft Word COM (Windows)"]
    PANDOC["Pandoc"]
  end

  FPDF --> FSHARED
  FHTML --> FSHARED
  FMD --> FSHARED
  FTXT --> FSHARED
  FEPUB --> FSHARED
  FODT --> FSHARED

  FSHARED --> R
  R --> E
  E --> LO
  E --> WCOM
  E --> PANDOC
```

**Diagram sources**
- [docx_pdf.js:1-8](file://frontend/tools/documents/docx_convertor/docx_pdf.js#L1-L8)
- [docx_html.js:1-8](file://frontend/tools/documents/docx_convertor/docx_html.js#L1-L8)
- [docx_md.js:1-8](file://frontend/tools/documents/docx_convertor/docx_md.js#L1-L8)
- [docx_txt.js:1-8](file://frontend/tools/documents/docx_convertor/docx_txt.js#L1-L8)
- [docx_epub.js:1-8](file://frontend/tools/documents/docx_convertor/docx_epub.js#L1-L8)
- [docx_odt.js:1-8](file://frontend/tools/documents/docx_convertor/docx_odt.js#L1-L8)
- [docx_convertor.js:1-100](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L1-L100)
- [router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [engine.py:1-200](file://backend/tools/documents/docx_convertor/engine.py#L1-L200)

**Section sources**
- [docx_convertor.js:1-100](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L1-L100)
- [router.py:1-60](file://backend/tools/documents/docx_convertor/router.py#L1-L60)
- [engine.py:1-120](file://backend/tools/documents/docx_convertor/engine.py#L1-L120)

## Core Components
- Shared frontend converter: validates DOCX files, displays a thumbnail and settings panel, submits conversion jobs, polls SSE progress, and shows the downloadable result.
- Backend router: exposes one endpoint per target format, accepts a single DOCX upload and optional output filename, enqueues an async job, and reports progress through a shared job store.
- Conversion engine: maps targets to engines:
  - PDF: tries native Microsoft Word COM automation on Windows first; falls back to LibreOffice headless.
  - HTML, ODT: LibreOffice headless.
  - TXT, EPUB, Markdown: Pandoc.

Key responsibilities:
- Format routing and media type mapping.
- Temporary-file isolation during conversions.
- Progress updates reported through a job ID.
- Error propagation from external tools.

**Section sources**
- [docx_convertor.js:1-120](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L1-L120)
- [router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [engine.py:1-200](file://backend/tools/documents/docx_convertor/engine.py#L1-L200)

## Architecture Overview
DOCX conversions use an asynchronous job model. The frontend immediately receives a `job_id`, then subscribes to Server-Sent Events for progress updates. When the backend finishes, the frontend downloads the converted file using the job ID.

```mermaid
sequenceDiagram
  participant User as "User"
  participant FE as "docx_convertor.js"
  participant Router as "router.py"
  participant Engine as "engine.py"
  participant LO as "LibreOffice"
  participant W as "Word COM"
  participant PD as "Pandoc"

  User->>FE: Select DOCX + click Convert
  FE->>Router: POST /api/docx/{target}/convert
  Router-->>FE: { job_id }
  FE->>FE: Subscribe to /api/progress/{job_id}

  Router->>Engine: convert_docx(data, target, job_id)
  alt PDF
    Engine->>W: Try Word COM export (Windows)
    alt Word success
      W-->>Engine: PDF bytes
    else Word unavailable or fails
      Engine->>LO: soffice --convert-to pdf
      LO-->>Engine: PDF bytes
    end
  else HTML or ODT
    Engine->>LO: soffice --convert-to html|odt
    LO-->>Engine: Output bytes
  else TXT, EPUB, MD
    Engine->>PD: pandoc docx -> target
    PD-->>Engine: Output bytes
  end

  Engine-->>Router: bytes
  Router-->>FE: Progress events via SSE
  FE-->>User: Download result
```

**Diagram sources**
- [docx_convertor.js:201-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L201-L362)
- [router.py:60-165](file://backend/tools/documents/docx_convertor/router.py#L60-L165)
- [engine.py:120-358](file://backend/tools/documents/docx_convertor/engine.py#L120-L358)

## Detailed Component Analysis

### PDF Conversion
Behavior:
- On Windows, ToolCEO attempts native Microsoft Word COM automation first. This path exports directly through Word and aims to preserve original fonts, weights, kerning, margins, styles, and layout more faithfully than generic converters.
- If Word COM is unavailable or fails, ToolCEO falls back to LibreOffice headless using `soffice --convert-to pdf` with the Writer PDF export filter.

Formatting preservation:
- Word COM PDF export is designed to retain original font families and emphasis without substituting italics with bold, and respects print optimization settings.
- LibreOffice PDF conversion uses the standard Writer PDF export filter. Layout, styles, tables, images, headers/footers, and page breaks are generally preserved according to LibreOffice’s rendering rules.

Quality and configuration:
- The current frontend does not expose PDF quality options.
- The Word COM path uses print optimization and bitmap handling for missing fonts.
- LibreOffice PDF conversion is invoked with fixed parameters; there is no user-facing DPI, compression, or embed-font toggle in this tool.

Word-specific features:
- Styles, paragraphs, lists, tables, images, headers/footers, page layout, and embedded objects are processed by the selected engine.
- Font availability matters: if a document uses fonts not present on the system running the converter, substitution can occur, especially with LibreOffice.

Practical example:
- Use DOCX to PDF when you need a printable, paginated document. Prefer environments with Microsoft Word installed if maximum fidelity of fonts and layout is critical.

Limitations:
- No advanced PDF generation controls such as custom DPI, color profile, or encryption are exposed through this tool.
- Complex interactive Word features (macros, content controls, certain ActiveX objects) are not expected to survive conversion.

**Section sources**
- [engine.py:120-220](file://backend/tools/documents/docx_convertor/engine.py#L120-L220)
- [engine.py:220-260](file://backend/tools/documents/docx_convertor/engine.py#L220-L260)

### HTML Conversion
Behavior:
- Converted by LibreOffice headless using `soffice --convert-to html`.

Formatting preservation:
- LibreOffice produces HTML that represents document structure, including headings, lists, links, tables, images, and basic styling derived from Word styles.
- Page-oriented concepts such as exact page size, headers/footers, and print-only elements may be represented differently because HTML is flow-based rather than page-based.

Use cases:
- Publishing Word content to websites or static site generators.
- Converting documentation drafts into web-friendly markup while retaining structural hierarchy.

Limitations:
- Exact page layout is not applicable in HTML.
- Complex Word features such as text boxes, floating objects, advanced table styling, and embedded Office objects may render as simplified HTML or be omitted.

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/docx_convertor/engine.py#L1-L120)
- [engine.py:260-358](file://backend/tools/documents/docx_convertor/engine.py#L260-L358)

### Markdown Conversion
Behavior:
- Converted by Pandoc with input format DOCX and output format Markdown.

Formatting preservation:
- Pandoc maps Word semantic structure to Markdown: headings, paragraphs, lists, links, images, code blocks, blockquotes, and tables where possible.
- Markdown is intentionally minimal; it preserves document semantics better than plain text while remaining portable.

Use cases:
- Extracting structured documentation content for Git repositories, READMEs, or documentation sites.
- Migrating Word manuscripts into authoring workflows that prefer Markdown.

Limitations:
- Complex tables, nested lists, footnotes, and advanced Word styles may be approximated.
- Images are typically referenced by URL or extracted asset paths depending on Pandoc’s handling; they may not be embedded inside the Markdown file itself.

**Section sources**
- [engine.py:260-358](file://backend/tools/documents/docx_convertor/engine.py#L260-L358)

### Text Conversion
Behavior:
- Converted by Pandoc with output format `plain`.

Formatting preservation:
- Output is plain text with minimal markup.
- Structure is flattened: headings become readable markers, lists and tables lose precise layout, and images are usually dropped or represented as placeholders depending on Pandoc’s behavior.

Use cases:
- Generating searchable plain-text versions of documents.
- Feeding document content into search indexes or text-processing pipelines.

Limitations:
- All rich formatting, images, tables, headers/footers, and page layout information is lost.
- International characters are handled by Pandoc’s default encoding behavior.

**Section sources**
- [engine.py:260-358](file://backend/tools/documents/docx_convertor/engine.py#L260-L358)

### EPUB Conversion
Behavior:
- Converted by Pandoc with output format EPUB.

Formatting preservation:
- EPUB is an e-book container. Pandoc maps Word semantics to EPUB chapters and navigation elements.
- Headings, paragraphs, lists, links, images, and simple tables are commonly preserved.

Use cases:
- Creating e-books from Word manuscripts.
- Preparing content for e-readers that support EPUB.

Limitations:
- Complex Word formatting, multi-column layouts, embedded Office objects, and precise typography are not fully portable to EPUB.
- Metadata such as title, author, and description may depend on Pandoc’s mapping of Word document properties.

**Section sources**
- [engine.py:260-358](file://backend/tools/documents/docx_convertor/engine.py#L260-L358)

### ODT Conversion
Behavior:
- Converted by LibreOffice headless using the Writer8 OpenDocument filter.

Formatting preservation:
- ODT is LibreOffice’s native editable format. Conversion generally preserves styles, tables, images, headers/footers, and page layout well enough for further editing in LibreOffice Writer or compatible editors.

Use cases:
- Migrating Word documents to an open-standard editable format.
- Preparing documents for collaborative editing in LibreOffice ecosystems.

Limitations:
- Some Word-specific features may map imperfectly to OpenDocument equivalents.
- Advanced or proprietary Word features may degrade or be omitted.

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/docx_convertor/engine.py#L1-L120)
- [engine.py:260-358](file://backend/tools/documents/docx_convertor/engine.py#L260-L358)

### Frontend Interface Behavior
The shared frontend module provides a uniform experience across all six DOCX converters:

- File validation: rejects non-DOCX files with a warning notification.
- Thumbnail and settings panel: shows a DOCX-style card, file size, optional output filename, and a Convert button.
- Submission: sends a `POST` request to `/api/docx/{target}/convert` with the uploaded file and optional `output_filename`.
- Progress: opens an EventSource connection to `/api/progress/{job_id}`, updates an indeterminate ring, and synchronizes background job state.
- Result: when the backend reports completion, it shows a download control for the converted file.

Available frontend options:
- Optional output filename. The extension is automatically appended to match the target format.
- File replacement through the Change file action.

No format-specific quality sliders or advanced toggles are exposed by the current frontend.

```mermaid
flowchart TD
  Start(["User picks DOCX"]) --> Validate["Validate .docx extension"]
  Validate --> Valid{"Valid?"}
  Valid -->|No| Warn["Show warning notification"]
  Valid -->|Yes| Thumb["Show DOCX thumbnail"]
  Thumb --> Panel["Show settings panel"]
  Panel --> Submit["Submit POST /api/docx/{target}/convert"]
  Submit --> SSE["Open SSE /api/progress/{job_id}"]
  SSE --> Running["Update progress ring"]
  Running --> Done{"Backend done?"}
  Done -->|No| Running
  Done -->|Yes| Download["Show download control"]
  Download --> Reset["Reset UI state"]
```

**Diagram sources**
- [docx_convertor.js:100-200](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L100-L200)
- [docx_convertor.js:201-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L201-L362)

**Section sources**
- [docx_convertor.js:1-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L1-L362)

## Dependency Analysis
Conversion decisions are centralized in the engine:

- Targets `pdf`, `html`, `odt` belong to the LibreOffice family.
- Targets `txt`, `epub`, `md` belong to the Pandoc family.
- PDF has a special two-stage strategy: try Word COM first, then LibreOffice.

```mermaid
flowchart TD
  Target["Target format"] --> IsPDF{"Is PDF?"}
  IsPDF -->|Yes| TryWord["Try Microsoft Word COM"]
  TryWord --> WordOK{"Word successful?"}
  WordOK -->|Yes| ReturnPDF["Return PDF bytes"]
  WordOK -->|No| LOConvert["LibreOffice PDF conversion"]
  IsPDF -->|No| IsLO{"Is HTML or ODT?"}
  IsLO -->|Yes| LOConvert
  IsLO -->|No| PandocConvert["Pandoc conversion"]
  LOConvert --> ReturnBytes["Return converted bytes"]
  PandocConvert --> ReturnBytes
```

**Diagram sources**
- [engine.py:120-358](file://backend/tools/documents/docx_convertor/engine.py#L120-L358)

**Section sources**
- [engine.py:120-358](file://backend/tools/documents/docx_convertor/engine.py#L120-L358)

## Performance Considerations
- External tool execution: conversions run subprocess calls to LibreOffice, Word COM, or Pandoc. Timeouts are enforced separately for LibreOffice and Pandoc.
- Large documents: complex DOCX files with many images, tables, embedded objects, or unusual fonts increase processing time and memory use during temporary file operations.
- PDF on Windows: Word COM avoids some generic conversion overhead but requires a working Microsoft Word installation and COM automation environment.
- Batch processing: ToolCEO uses an async job executor and SSE progress updates. Each conversion is a separate job. The frontend currently supports single-file conversion per tool invocation. There is no built-in multi-file batch queue in the DOCX converter modules themselves.
- Optimization tips:
  - Reduce image resolution before conversion when PDF size matters.
  - Avoid excessive embedded objects or very large embedded binaries.
  - Ensure required external tools are installed and discoverable so fallbacks do not trigger unnecessarily.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Font Substitution
Symptoms:
- Fonts look different in PDF or ODT output.
- Italics appear as bold or spacing changes occur.

Likely causes:
- The converter system cannot find the exact fonts used by the source DOCX.
- LibreOffice substitutes missing fonts.
- Word COM was not available, causing a fallback to LibreOffice.

Mitigations:
- Install the same fonts on the system running the backend.
- Prefer environments with Microsoft Word installed for maximum PDF fidelity.
- Embed fonts in the source DOCX where possible.

**Section sources**
- [engine.py:120-220](file://backend/tools/documents/docx_convertor/engine.py#L120-L220)

### Table Formatting Loss or Changes
Symptoms:
- Tables shift columns, borders change, or merged cells behave unexpectedly.

Likely causes:
- Target format limitations (Markdown, plain text).
- Differences between Word and LibreOffice/Pandoc table models.
- Complex nested tables or conditional formatting.

Mitigations:
- For PDF or ODT, check whether LibreOffice rendered the table as expected.
- For Markdown, expect simplified table representation.
- Simplify complex table structures if downstream compatibility is required.

**Section sources**
- [engine.py:260-358](file://backend/tools/documents/docx_convertor/engine.py#L260-L358)

### Image Resolution Changes
Symptoms:
- Images look pixelated or too small after conversion.

Likely causes:
- Export filters resample or scale images.
- Embedded high-resolution images are downscaled by the target format or converter.
- Word COM bitmap handling differs from LibreOffice rasterization.

Mitigations:
- Prepare images at the desired output resolution.
- Avoid excessively large embedded images unless necessary.
- Verify results in both Word COM and LibreOffice scenarios.

**Section sources**
- [engine.py:120-220](file://backend/tools/documents/docx_convertor/engine.py#L120-L220)

### Headers, Footers, and Page Layout Issues
Symptoms:
- Headers or footers are missing or misplaced.
- Page breaks do not align with expectations.

Likely causes:
- HTML and Markdown are not page-oriented formats.
- LibreOffice or Pandoc may interpret complex page sections differently.
- Word-only print-only elements may not map cleanly.

Mitigations:
- Use PDF or ODT for strict page-layout requirements.
- Simplify complex section layouts.
- Test with the preferred target engine.

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/docx_convertor/engine.py#L1-L120)
- [engine.py:260-358](file://backend/tools/documents/docx_convertor/engine.py#L260-L358)

### Metadata Preservation
Observations:
- The engine’s public info helper returns only file size for DOCX inspection.
- The router stores the generated filename and MIME type for job results.
- Metadata preservation beyond filename depends on the external tool’s default behavior.

Recommendations:
- Treat DOCX-to-PDF/ODT conversions as fidelity-focused but not guaranteed metadata-preserving pipelines.
- If rich metadata is required, post-process outputs with dedicated metadata tools.

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/docx_convertor/engine.py#L1-L120)
- [router.py:1-60](file://backend/tools/documents/docx_convertor/router.py#L1-L60)

### Character Encoding and International Content
Behavior:
- Pandoc output media types include UTF-8 declarations for text-based formats.
- LibreOffice and Word handle Unicode according to the underlying system and document encoding.

Recommendations:
- Ensure the backend environment supports the languages in the source document.
- Verify output encoding when consuming plain text or HTML programmatically.

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/docx_convertor/engine.py#L1-L120)

### Job and Upload Errors
Common symptoms:
- “Upload failed” in the frontend.
- Conversion error messages from the backend.
- SSE connection loss.

Likely causes:
- Unsupported file type.
- Missing external tool installation.
- Subprocess timeout.
- External tool returning a non-zero exit code.

Mitigations:
- Confirm the file is a valid DOCX.
- Install LibreOffice and Pandoc where needed.
- Increase timeouts if converting very large documents.
- Check backend logs for external tool stderr details.

**Section sources**
- [docx_convertor.js:201-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L201-L362)
- [router.py:60-165](file://backend/tools/documents/docx_convertor/router.py#L60-L165)
- [engine.py:260-358](file://backend/tools/documents/docx_convertor/engine.py#L260-L358)

## Conclusion
ToolCEO’s DOCX converters provide six output formats backed by mature external tools. PDF conversion prioritizes fidelity through Microsoft Word COM on Windows with a LibreOffice fallback. HTML and ODT rely on LibreOffice, while Markdown, Text, and EPUB rely on Pandoc. The frontend offers a consistent, progress-driven workflow with optional output filenames but no advanced quality controls. Users should choose targets carefully: PDF and ODT for layout-sensitive workflows, HTML for web publishing, Markdown for documentation portability, Text for searchability, and EPUB for e-book distribution. For large or complex documents, prepare assets, ensure external tools are installed, and test the target format against the expected fidelity requirements.