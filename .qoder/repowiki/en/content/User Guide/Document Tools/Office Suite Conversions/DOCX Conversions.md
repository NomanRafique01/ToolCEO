# DOCX Conversions

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/docx_convertor/engine.py)
- [router.py](file://backend/tools/documents/docx_convertor/router.py)
- [docx_convertor.js](file://frontend/tools/documents/docx_convertor/docx_convertor.js)
- [docx_pdf.js](file://frontend/tools/documents/docx_convertor/docx_pdf.js)
- [docx_html.js](file://frontend/tools/documents/docx_convertor/docx_html.js)
- [docx_md.js](file://frontend/tools/documents/docx_convertor/docx_md.js)
- [docx_epub.js](file://frontend/tools/documents/docx_convertor/docx_epub.js)
- [docx_odt.js](file://frontend/tools/documents/docx_convertor/docx_odt.js)
- [docx_txt.js](file://frontend/tools/documents/docx_convertor/docx_txt.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Supported DOCX Output Formats](#supported-docx-output-formats)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Formatting Preservation Behavior](#formatting-preservation-behavior)
7. [Metadata Handling](#metadata-handling)
8. [Table, Image, and Layout Behavior](#table-image-and-layout-behavior)
9. [Practical Conversion Examples](#practical-conversion-examples)
10. [Batch Processing Workflows](#batch-processing-workflows)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Performance Considerations](#performance-considerations)
13. [Conclusion](#conclusion)

## Introduction
This document explains how DOCX (Microsoft Word) conversions are implemented in the project. It covers supported output formats, backend conversion engines, frontend upload and progress handling, formatting preservation expectations, metadata behavior, table/image/layout considerations, batch workflows, troubleshooting, and performance guidance.

The system exposes a FastAPI router for asynchronous DOCX conversions and uses external tools—LibreOffice headless, optional native Microsoft Word via COM on Windows, and Pandoc—to perform the actual conversions. The frontend provides a shared DOCX conversion UI that delegates to six thin tool modules: PDF, HTML, ODT, TXT, EPUB, and Markdown.

## Project Structure
DOCX conversion functionality is split between backend and frontend code:

- Backend router defines REST endpoints under `/api/docx/{target}/convert`.
- Backend engine selects an appropriate conversion engine based on target format.
- Frontend shared logic handles file selection, settings panel, submission, SSE progress, and download.
- Frontend tool files are thin wrappers that register each DOCX target.

```mermaid
graph TB
  FE_UI["Frontend DOCX Tool Modules<br/>docx_pdf.js / docx_html.js / docx_md.js / docx_epub.js / docx_odt.js / docx_txt.js"]
  FE_SHARED["Frontend Shared Logic<br/>docx_convertor.js"]
  API["FastAPI Router<br/>/api/docx/{target}/convert"]
  EXEC["Job Executor<br/>job_executor"]
  ENGINE["Conversion Engine<br/>engine.py"]
  LO["LibreOffice Headless"]
  WORD["Microsoft Word COM<br/>(Windows only)"]
  PANDOC["Pandoc"]

  FE_UI --> FE_SHARED
  FE_SHARED --> API
  API --> EXEC
  EXEC --> ENGINE
  ENGINE --> LO
  ENGINE --> WORD
  ENGINE --> PANDOC
```

**Diagram sources**
- [router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [docx_convertor.js:1-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L1-L362)
- [docx_pdf.js:1-8](file://frontend/tools/documents/docx_convertor/docx_pdf.js#L1-L8)
- [docx_html.js:1-8](file://frontend/tools/documents/docx_convertor/docx_html.js#L1-L8)
- [docx_md.js:1-8](file://frontend/tools/documents/docx_convertor/docx_md.js#L1-L8)
- [docx_epub.js:1-8](file://frontend/tools/documents/docx_convertor/docx_epub.js#L1-L8)
- [docx_odt.js:1-8](file://frontend/tools/documents/docx_convertor/docx_odt.js#L1-L8)
- [docx_txt.js:1-8](file://frontend/tools/documents/docx_convertor/docx_txt.js#L1-L8)

**Section sources**
- [router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [docx_convertor.js:1-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L1-L362)

## Supported DOCX Output Formats
The DOCX conversion pipeline supports these targets:

| Target | Output Format | Backend Engine | Notes |
|---|---|---|---|
| `pdf` | PDF (`application/pdf`) | Native Word COM on Windows if available; otherwise LibreOffice headless | Word COM preserves fonts and layout more reliably on Windows |
| `html` | HTML (`text/html; charset=utf-8`) | LibreOffice headless | Uses LibreOffice writer HTML export |
| `odt` | ODT (`application/vnd.oasis.opendocument.text`) | LibreOffice headless | Writer8 filter |
| `txt` | Plain text (`text/plain; charset=utf-8`) | Pandoc with `-f docx -t plain --standalone` | Structural semantics may be simplified |
| `epub` | EPUB (`application/epub+zip`) | Pandoc with `-f docx -t epub --standalone` | E-book structure depends on Pandoc and source document styles |
| `md` | Markdown (`text/markdown; charset=utf-8`) | Pandoc with `-f docx -t markdown --standalone` | Markdown flavor and semantic mapping depend on Pandoc |

The router maps each target to a route path and media type. The engine validates the requested format and dispatches to the correct converter.

**Section sources**
- [router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)

## Architecture Overview
The end-to-end flow is asynchronous:

1. User selects a `.docx` file in the frontend.
2. Frontend shows a scan placeholder, then a thumbnail and settings panel.
3. On submit, frontend sends a POST request to `/api/docx/{target}/convert`.
4. Router reads the uploaded bytes, computes the output filename, creates a job, and submits it to the job executor.
5. A worker calls `convert_docx`, which selects Word COM, LibreOffice, or Pandoc.
6. Progress updates are emitted through the job store and exposed via Server-Sent Events.
7. When complete, the frontend receives the final job state and shows a download button.

```mermaid
sequenceDiagram
  participant Browser as "Browser"
  participant FE as "Frontend DOCX UI"
  participant API as "FastAPI Router"
  participant JobStore as "Job Store"
  participant Worker as "Worker"
  participant Engine as "Conversion Engine"
  participant Tool as "External Tool"

  Browser->>FE: Select .docx file
  FE->>FE: Show thumbnail + settings
  FE->>API: POST /api/docx/{target}/convert
  API->>JobStore: Create job
  API-->>Browser: { job_id }
  API->>JobStore: Submit worker
  Worker->>Engine: convert_docx(data, target, job_id)
  Engine->>Tool: LibreOffice / Word COM / Pandoc
  Tool-->>Engine: Converted bytes
  Engine->>JobStore: Set done with result
  JobStore-->>FE: SSE progress/done
  FE->>Browser: Show download
```

**Diagram sources**
- [docx_convertor.js:201-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L201-L362)
- [router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [engine.py:320-358](file://backend/tools/documents/docx_convertor/engine.py#L320-L358)

## Detailed Component Analysis

### Backend Router
The router exposes six conversion endpoints under `/api/docx`:

- `POST /api/docx/pdf/convert`
- `POST /api/docx/html/convert`
- `POST /api/docx/odt/convert`
- `POST /api/docx/txt/convert`
- `POST /api/docx/epub/convert`
- `POST /api/docx/md/convert`

Each endpoint accepts:
- `file`: UploadFile containing the DOCX.
- `output_filename`: Optional desired output name; defaults to the input stem plus the target extension.

On success, the router returns `{"job_id": ...}` with HTTP status 202. Errors from the worker are stored through the job store and surfaced to the frontend via SSE.

```mermaid
flowchart TD
  Start["POST /api/docx/{target}/convert"] --> ReadFile["Read uploaded bytes"]
  ReadFile --> ComputeName["Compute output filename"]
  ComputeName --> CreateJob["Create job"]
  CreateJob --> SubmitWorker["Submit worker thread"]
  SubmitWorker --> ReturnJobId["Return { job_id }"]
```

**Diagram sources**
- [router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)

**Section sources**
- [router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)

### Backend Conversion Engine
The engine centralizes conversion logic:

- **Target classification**:
  - LibreOffice targets: `pdf`, `html`, `odt`.
  - Pandoc targets: `txt`, `epub`, `md`.
- **PDF special case**:
  - Tries native Microsoft Word COM on Windows first.
  - Falls back to LibreOffice headless if Word COM is unavailable or fails.
- **LibreOffice conversion**:
  - Writes input to a temporary directory.
  - Runs LibreOffice headless with the appropriate writer filter.
  - Reads the generated output file.
- **Pandoc conversion**:
  - Writes input as `input.docx`.
  - Runs Pandoc with `-f docx -t <format> --standalone`.
  - Reads the generated output file.
- **Public API**:
  - `convert_docx(data, target_format, job_id)` converts and raises `ValueError` for unsupported formats and `RuntimeError` when engines fail.
  - `get_docx_info(data)` currently returns only file size.

```mermaid
flowchart TD
  Entry["convert_docx(data, target, job_id)"] --> Validate["Validate target format"]
  Validate --> IsPdf{"Target is PDF?"}
  IsPdf -->|Yes| ToPdf["_convert_to_pdf()"]
  IsPdf -->|No| IsLO{"Target is pdf/html/odt?"}
  IsLO -->|Yes| LibO["_convert_with_libreoffice()"]
  IsLO -->|No| Pandoc["_convert_with_pandoc()"]

  ToPdf --> TryWord["Try Word COM on Windows"]
  TryWord --> WordSuccess{"Word COM succeeded?"}
  WordSuccess -->|Yes| ReturnPdf["Return PDF bytes"]
  WordSuccess -->|No| FallbackLibO["Fallback to LibreOffice PDF"]
  FallbackLibO --> ReturnPdf

  LibO --> ReturnResult["Return converted bytes"]
  Pandoc --> ReturnResult
```

**Diagram sources**
- [engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)

**Section sources**
- [engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)

### Frontend Shared DOCX UI
The shared module `docx_convertor.js` implements the common DOCX workflow:

- Validates that the selected file ends with `.docx`.
- Shows a short simulated scan, then displays a thumbnail and settings panel.
- Allows an optional output filename.
- Submits the file and optional filename to the backend.
- Connects to `/api/progress/{job_id}` using EventSource.
- Updates progress, handles errors, and finally shows a download button.

Each target-specific file is a thin wrapper exporting handler functions mapped to a tool ID such as `docx-pdf`, `docx-html`, etc.

```mermaid
flowchart TD
  Pick["handleDocxFilePicked(file, toolId)"] --> ValidateExt{"File ends with .docx?"}
  ValidateExt -->|No| Warn["Show warning notification"]
  ValidateExt -->|Yes| ShowThumb["Show thumbnail + settings panel"]
  ShowThumb --> Submit["User clicks Convert"]
  Submit --> FormData["Create FormData with file + output_filename"]
  FormData --> Fetch["POST /api/docx/{route}/convert"]
  Fetch --> SSE["Connect to /api/progress/{job_id}"]
  SSE --> Done{"State is done?"}
  Done -->|Yes| Download["Show download button"]
  Done -->|No| Update["Update progress ring"]
```

**Diagram sources**
- [docx_convertor.js:1-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L1-L362)

**Section sources**
- [docx_convertor.js:1-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L1-L362)
- [docx_pdf.js:1-8](file://frontend/tools/documents/docx_convertor/docx_pdf.js#L1-L8)
- [docx_html.js:1-8](file://frontend/tools/documents/docx_convertor/docx_html.js#L1-L8)
- [docx_md.js:1-8](file://frontend/tools/documents/docx_convertor/docx_md.js#L1-L8)
- [docx_epub.js:1-8](file://frontend/tools/documents/docx_convertor/docx_epub.js#L1-L8)
- [docx_odt.js:1-8](file://frontend/tools/documents/docx_convertor/docx_odt.js#L1-L8)
- [docx_txt.js:1-8](file://frontend/tools/documents/docx_convertor/docx_txt.js#L1-L8)

## Formatting Preservation Behavior
Formatting preservation depends heavily on the target format and the underlying conversion tool.

| Element | PDF | HTML | ODT | TXT | EPUB | Markdown |
|---|---:|---:|---:|---:|---:|---:|
| Fonts | Best preserved with Word COM on Windows; LibreOffice may substitute missing fonts | Depends on exported CSS and available fonts | Preserves font families within OpenDocument structure | Not applicable | Styles rendered by reader; font availability matters | Not applicable |
| Bold / Italic | Strongly preserved by Word COM; LibreOffice generally good | Usually preserved through CSS classes/styles | Preserved as part of OpenDocument styles | Not applicable | Preserved if source styles map to EPUB styles | Usually preserved as emphasis markers |
| Headings | Preserved visually; structural tags depend on exporter | Preserved through heading elements when LibreOffice exports them | Preserved through OpenDocument heading styles | Not applicable | Preserved if source headings map to EPUB heading levels | Preserved through Markdown heading syntax |
| Lists | Preserved visually | Usually preserved as list elements | Preserved through list styles | Flattened into text lines | Preserved if source lists map to EPUB list markup | Preserved through Markdown list syntax |
| Tables | Preserved visually; complex nested tables may simplify | May flatten or approximate complex layouts | Preserved through table structures | Flattened text | Depends on EPUB rendering and Pandoc mapping | Approximated with Markdown tables where possible |
| Images | Embedded; quality depends on source and exporter | Embedded or referenced depending on export behavior | Embedded in ODT package | Removed | Embedded in EPUB package | Usually removed unless explicitly handled by Pandoc |
| Hyperlinks | Preserved in PDF viewers | Preserved as links in HTML | Preserved in ODT | Removed | Preserved if link data survives Pandoc mapping | Usually removed unless explicitly handled by Pandoc |
| Section/Page Layout | Page breaks and margins best preserved with Word COM; LibreOffice approximates page model | No page model; web flow model | Page-like structure preserved through document properties | No page model | No page model; reflowable | No page model |

Important implementation notes:
- PDF conversion tries native Microsoft Word COM on Windows first because it preserves original font families, boldness, italics, kerning, margins, styles, and layouts more reliably than LibreOffice.
- LibreOffice is used for PDF fallback and for HTML/ODT conversion.
- Pandoc is used for TXT, EPUB, and Markdown. Pandoc translates document structure into its own output representation, so fidelity varies.

**Section sources**
- [engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)

## Metadata Handling
DOCX metadata handling is limited in this implementation:

- The engine’s public info helper returns only file size: `{"file_size": len(data)}`.
- There is no explicit extraction or forwarding of DOCX core properties such as author, title, subject, creation date, modification date, or custom properties.
- Conversion outputs are produced by external tools:
  - LibreOffice may preserve some document properties in PDF metadata or ODT properties depending on its configuration.
  - Pandoc may propagate limited metadata into EPUB or Markdown depending on Pandoc’s default behavior.
  - Word COM exports PDF without additional metadata options being configured in the current code.

If application-level metadata preservation is required, the current architecture would need extensions to extract DOCX properties before conversion and write them into the target format.

**Section sources**
- [engine.py:80-95](file://backend/tools/documents/docx_convertor/engine.py#L80-L95)

## Table, Image, and Layout Behavior

### Table Conversion Behavior
- **PDF**: Tables are primarily visual. Complex nested tables, merged cells, or floating objects may not translate perfectly, especially when falling back to LibreOffice.
- **HTML**: LibreOffice exports tables using HTML elements, but complex layouts may degrade.
- **ODT**: Tables are preserved through OpenDocument table structures and are usually well-supported.
- **TXT**: Tables become plain text; alignment and borders are lost.
- **EPUB**: Tables depend on Pandoc mapping and EPUB reader support.
- **Markdown**: Pandoc may generate Markdown tables for simple tabular data; complex tables are approximated or flattened.

### Image Embedding and Optimization
- **PDF**: Images are embedded by the chosen exporter. Word COM and LibreOffice use different image handling strategies, so image quality can vary.
- **HTML**: Images may be embedded or referenced depending on LibreOffice export behavior.
- **ODT**: Images are packaged inside the ODT archive.
- **TXT**: Images are not represented in plain text.
- **EPUB**: Images may be embedded if Pandoc includes them; otherwise they are dropped.
- **Markdown**: Images are not automatically included unless explicitly configured in Pandoc.

There is no explicit image optimization, resizing, compression, or format conversion step in the DOCX conversion engine.

### Section and Page Layout Preservation
- **PDF**: Word COM preserves fonts, margins, and layout most reliably. LibreOffice approximates the page model and may shift content across pages.
- **HTML, TXT, EPUB, Markdown**: These are not page-oriented formats. Layout is replaced by flow-based rendering, so section/page breaks do not translate directly.
- **ODT**: Retains document structure and page-related properties better than web or e-book formats, but exact visual layout still depends on the viewer.

**Section sources**
- [engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)

## Practical Conversion Examples

### Example 1: Convert a Simple DOCX to PDF
Useful for preserving visual layout, headings, lists, and images.

Recommended approach:
- Use the DOCX PDF tool.
- On Windows, ensure Microsoft Word is installed so Word COM can run.
- If Word COM is unavailable, LibreOffice will be used as a fallback.

Expected behavior:
- Visual layout, fonts, and images are preserved best when Word COM succeeds.
- With LibreOffice, fonts may be substituted if missing, and page breaks may shift slightly.

**Section sources**
- [engine.py:201-260](file://backend/tools/documents/docx_convertor/engine.py#L201-L260)
- [engine.py:262-275](file://backend/tools/documents/docx_convertor/engine.py#L262-L275)
- [docx_pdf.js:1-8](file://frontend/tools/documents/docx_convertor/docx_pdf.js#L1-L8)

### Example 2: Convert a Styled DOCX to HTML
Useful for web publishing or previewing content.

Recommended approach:
- Use the DOCX HTML tool.
- Expect LibreOffice to generate HTML with CSS styling.

Expected behavior:
- Headings, paragraphs, lists, tables, and images are usually preserved.
- Complex layouts may not match the original Word page layout exactly.

**Section sources**
- [engine.py:110-175](file://backend/tools/documents/docx_convertor/engine.py#L110-L175)
- [docx_html.js:1-8](file://frontend/tools/documents/docx_convertor/docx_html.js#L1-L8)

### Example 3: Convert a DOCX to Markdown
Useful for documentation pipelines.

Recommended approach:
- Use the DOCX Markdown tool.
- Rely on Pandoc to map headings, lists, tables, and emphasis.

Expected behavior:
- Semantic structure is often preserved at the level Pandoc understands.
- Images, hyperlinks, and complex formatting may be simplified or dropped.

**Section sources**
- [engine.py:277-318](file://backend/tools/documents/docx_convertor/engine.py#L277-L318)
- [docx_md.js:1-8](file://frontend/tools/documents/docx_convertor/docx_md.js#L1-L8)

### Example 4: Convert a DOCX to EPUB
Useful for e-book distribution.

Recommended approach:
- Use the DOCX EPUB tool.
- Ensure the source document uses clear heading styles for chapter structure.

Expected behavior:
- EPUB structure depends on Pandoc’s DOCX-to-EPUB mapping.
- Reader appearance depends on device and EPUB renderer.

**Section sources**
- [engine.py:277-318](file://backend/tools/documents/docx_convertor/engine.py#L277-L318)
- [docx_epub.js:1-8](file://frontend/tools/documents/docx_convertor/docx_epub.js#L1-L8)

### Example 5: Convert a DOCX to ODT
Useful for OpenDocument interoperability.

Recommended approach:
- Use the DOCX ODT tool.

Expected behavior:
- LibreOffice writes an ODT using the writer8 filter.
- Styles, tables, and images are generally preserved within the OpenDocument structure.

**Section sources**
- [engine.py:110-175](file://backend/tools/documents/docx_convertor/engine.py#L110-L175)
- [docx_odt.js:1-8](file://frontend/tools/documents/docx_convertor/docx_odt.js#L1-L8)

### Example 6: Convert a DOCX to Plain Text
Useful for search indexing or content extraction.

Recommended approach:
- Use the DOCX TXT tool.

Expected behavior:
- Content becomes plain text.
- Formatting, images, tables, and links are not preserved structurally.

**Section sources**
- [engine.py:277-318](file://backend/tools/documents/docx_convertor/engine.py#L277-L318)
- [docx_txt.js:1-8](file://frontend/tools/documents/docx_convertor/docx_txt.js#L1-L8)

## Batch Processing Workflows
The current backend routes accept one file per request and return a job ID. The frontend expects a single-file upload per tool invocation. Batch processing must therefore be implemented at a higher level:

1. Collect multiple DOCX files.
2. For each file, create a separate conversion request to `/api/docx/{target}/convert`.
3. Track returned job IDs.
4. Subscribe to `/api/progress/{job_id}` for each job.
5. Aggregate results and trigger downloads when jobs finish.
6. Handle partial failures by retrying or logging failed job IDs.

A safe batch strategy should:
- Limit concurrent jobs to avoid overwhelming external tools.
- Retry transient failures.
- Preserve original filenames or assign deterministic output names.
- Report overall progress as completed/failed counts.

```mermaid
flowchart TD
  Start["Collect N DOCX files"] --> Split["Split into individual jobs"]
  Split --> Enqueue["Enqueue each file to /api/docx/{target}/convert"]
  Enqueue --> Track["Track job IDs"]
  Track --> Subscribe["Subscribe to /api/progress/{job_id}"]
  Subscribe --> Complete{"All jobs finished?"}
  Complete -->|No| Wait["Wait for next event"]
  Complete -->|Yes| Aggregate["Aggregate results"]
  Aggregate --> Download["Download successful outputs"]
```

[No diagram sources needed since this diagram shows conceptual batch workflow, not a direct mapping to a single source file]

## Troubleshooting Guide

### Issue: Unsupported Target Format
**Symptoms:**
- Conversion fails immediately with a value error about unsupported format.

**Cause:**
- The requested target is not one of `pdf`, `html`, `odt`, `txt`, `epub`, `md`.

**Resolution:**
- Use one of the supported targets defined by the router and engine.

**Section sources**
- [engine.py:320-358](file://backend/tools/documents/docx_convertor/engine.py#L320-L358)

### Issue: LibreOffice Missing
**Symptoms:**
- PDF fallback, HTML, or ODT conversion fails with a runtime error indicating the engine is unavailable.

**Cause:**
- LibreOffice is not installed or cannot be found.

**Resolution:**
- Install LibreOffice and make sure the executable is discoverable by the environment.

**Section sources**
- [engine.py:110-175](file://backend/tools/documents/docx_convertor/engine.py#L110-L175)

### Issue: Pandoc Missing
**Symptoms:**
- TXT, EPUB, or Markdown conversion fails with a runtime error indicating Pandoc is unavailable.

**Cause:**
- Pandoc is not installed or cannot be found.

**Resolution:**
- Install Pandoc and ensure it is available in the process environment.

**Section sources**
- [engine.py:277-318](file://backend/tools/documents/docx_convertor/engine.py#L277-L318)

### Issue: Font Substitution in PDF
**Symptoms:**
- PDF looks correct but fonts differ from the original Word document.

**Likely cause:**
- Word COM was unavailable, so LibreOffice performed the conversion.
- Required fonts are missing on the server.

**Resolution:**
- On Windows, install Microsoft Word to enable Word COM.
- Install missing fonts used by the document.
- Prefer PDF conversion on Windows when font fidelity is critical.

**Section sources**
- [engine.py:201-260](file://backend/tools/documents/docx_convertor/engine.py#L201-L260)
- [engine.py:262-275](file://backend/tools/documents/docx_convertor/engine.py#L262-L275)

### Issue: Table Structure Loss
**Symptoms:**
- Tables appear flattened, misaligned, or partially missing after conversion.

**Likely cause:**
- Target format does not preserve table structure (e.g., TXT).
- Complex tables exceed the capabilities of the exporter.
- Pandoc or LibreOffice could not map complex DOCX table features.

**Resolution:**
- Use ODT for maximum table fidelity.
- Avoid extremely complex nested tables for lightweight formats.
- Verify output in a viewer that supports the target format.

**Section sources**
- [engine.py:110-175](file://backend/tools/documents/docx_convertor/engine.py#L110-L175)
- [engine.py:277-318](file://backend/tools/documents/docx_convertor/engine.py#L277-L318)

### Issue: Image Quality Degradation
**Symptoms:**
- Images look compressed, resized, or lower resolution in the output.

**Likely cause:**
- External tool rasterization or embedding behavior.
- No explicit image optimization control in the conversion engine.

**Resolution:**
- Use high-resolution source images.
- Prefer Word COM for PDF when image fidelity matters.
- Inspect output with the target viewer rather than relying on previews.

**Section sources**
- [engine.py:110-175](file://backend/tools/documents/docx_convertor/engine.py#L110-L175)
- [engine.py:201-260](file://backend/tools/documents/docx_convertor/engine.py#L201-L260)

### Issue: Frontend Upload Fails
**Symptoms:**
- Frontend shows “Upload failed” or network error.

**Likely causes:**
- Backend is not running.
- CORS or routing mismatch.
- Invalid file extension.

**Resolution:**
- Ensure the backend server is running at the expected address.
- Confirm the file extension is `.docx`.
- Check browser console and backend logs for detailed errors.

**Section sources**
- [docx_convertor.js:201-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L201-L362)

## Performance Considerations

### Large Documents
- Each conversion writes the DOCX to a temporary directory and reads the output file.
- Memory usage includes the full input bytes plus the temporary files created by external tools.
- PDF generation with Word COM or LibreOffice can be memory-intensive for large documents with many images.

Recommendations:
- Process large documents during off-peak hours.
- Avoid very large concurrent batches.
- Monitor external tool timeouts:
  - LibreOffice timeout: 300 seconds.
  - Pandoc timeout: 120 seconds.

**Section sources**
- [engine.py:25-35](file://backend/tools/documents/docx_convertor/engine.py#L25-L35)
- [engine.py:110-175](file://backend/tools/documents/docx_convertor/engine.py#L110-L175)
- [engine.py:277-318](file://backend/tools/documents/docx_convertor/engine.py#L277-L318)

### Timeouts and Errors
- LibreOffice and Pandoc conversions raise `RuntimeError` on timeout or non-zero exit codes.
- The router wraps worker exceptions and stores them through the job store.
- Frontend displays errors from SSE events.

Recommendations:
- Increase external tool limits if necessary at the infrastructure level.
- Log stderr/stdout details from converters for diagnosis.
- Implement retries for transient failures.

**Section sources**
- [engine.py:110-175](file://backend/tools/documents/docx_convertor/engine.py#L110-L175)
- [engine.py:277-318](file://backend/tools/documents/docx_convertor/engine.py#L277-L318)
- [router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [docx_convertor.js:201-362](file://frontend/tools/documents/docx_convertor/docx_convertor.js#L201-L362)

### Memory Management Strategies
- Input bytes are held in memory until conversion completes.
- Temporary directories are created and cleaned up around each conversion.
- No streaming conversion is implemented; entire files are processed at once.

Best practices:
- Limit concurrent jobs.
- Avoid uploading excessively large DOCX files without compression or preprocessing.
- Consider chunked or queued processing for high-throughput environments.

**Section sources**
- [engine.py:110-175](file://backend/tools/documents/docx_convertor/engine.py#L110-L175)
- [engine.py:277-318](file://backend/tools/documents/docx_convertor/engine.py#L277-L318)

## Conclusion
The DOCX conversion feature provides six supported outputs: PDF, HTML, ODT, TXT, EPUB, and Markdown. PDF conversion prefers native Word COM on Windows for maximum fidelity, falling back to LibreOffice. HTML and ODT rely on LibreOffice, while TXT, EPUB, and Markdown rely on Pandoc. The frontend offers a consistent upload, progress, and download experience across all targets.

For production use, pay attention to font availability, table complexity, image handling, and external tool installation. Batch processing requires orchestrating multiple asynchronous jobs. If metadata preservation or advanced image optimization is required, the current engine should be extended to extract and inject metadata and to configure external conversion tools explicitly.