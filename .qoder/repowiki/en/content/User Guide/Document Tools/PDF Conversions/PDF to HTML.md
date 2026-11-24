# PDF to HTML

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py)
- [router.py](file://backend/tools/documents/pdf_convertor/pdf_html/router.py)
- [pdf_converter.py](file://backend/converters/pdf_converter.py)
- [pdf_engine.py](file://backend/converters/pdf_engine.py)
- [pdf_html.js](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.js)
- [pdf_html.css](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.css)
- [README.md](file://README.md)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Supported Content Elements](#supported-content-elements)
7. [PDF-Specific Features](#pdf-specific-features)
8. [HTML Generation and Styling Strategy](#html-generation-and-styling-strategy)
9. [Responsive and Accessibility Considerations](#responsive-and-accessibility-considerations)
10. [Use Cases and Examples](#use-cases-and-examples)
11. [Challenges and Limitations](#challenges-and-limitations)
12. [Customization and Integration Guide](#customization-and-integration-guide)
13. [Dependency Analysis](#dependency-analysis)
14. [Performance Considerations](#performance-considerations)
15. [Troubleshooting Guide](#troubleshooting-guide)
16. [Conclusion](#conclusion)

## Introduction
This document explains how the project converts PDF documents into web-friendly HTML. The implementation provides two conversion paths:

- **Primary path:** A dedicated PDF-to-HTML tool that uses LibreOffice headless for layout-aware conversion and applies post-processing to improve semantic structure, table detection, paragraph flow, and heading promotion.
- **Alternative path:** A Pandoc-based conversion function in the shared converter layer.

The frontend exposes a single-file conversion workflow with file selection, thumbnail preview, background job progress, and result download. The backend is a FastAPI service that runs locally, integrates with a background job executor, and returns either synchronous metadata or asynchronous conversion results.

The goal is to produce readable, semantically useful HTML while preserving as much structure as possible from the source PDF. Because PDFs are primarily presentation formats rather than semantic documents, the converter combines external conversion tools with heuristics to infer headings, tables, and paragraph continuity.

## Project Structure
The PDF-to-HTML capability spans three layers:

| Layer | Responsibility | Key files |
|---|---|---|
| Frontend UI | File selection, thumbnail preview, settings panel, job submission, progress display, and download handling | `frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.js`, `frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.css` |
| Backend API | Local HTTP endpoints, job queue integration, progress reporting, and error handling | `backend/tools/documents/pdf_convertor/pdf_html/router.py` |
| Conversion engine | PDF inspection, optional OCR pre-pass, LibreOffice conversion, and HTML cleanup | `backend/tools/documents/pdf_convertor/pdf_html/engine.py` |
| Shared converters | Alternative Pandoc-based PDF-to-HTML and other PDF utilities | `backend/converters/pdf_converter.py`, `backend/converters/pdf_engine.py` |

```mermaid
graph TB
    subgraph "Frontend"
        FUI["PDF HTML UI<br/>pdf_html.js"]
        FCSS["Tool Styles<br/>pdf_html.css"]
    end

    subgraph "Backend API"
        FR["Router<br/>/api/pdf/html/*"]
        FE["Job Executor<br/>Background workers"]
    end

    subgraph "Conversion Engine"
        E["PDF → HTML Engine<br/>LibreOffice + Post-processing"]
        PC["Shared Converter<br/>Pandoc fallback"]
    end

    subgraph "External Tools"
        LO["LibreOffice Headless"]
        TO["Tesseract OCR"]
        PM["PyMuPDF"]
        PD["Pandoc"]
    end

    FUI --> FR
    FCSS --> FUI
    FR --> FE
    FE --> E
    E --> LO
    E --> PM
    E --> TO
    PC --> PD
```

**Diagram sources**
- [pdf_html.js:1-40](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.js#L1-L40)
- [pdf_html.css:1-20](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.css#L1-L20)
- [router.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L1-L40)
- [engine.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L1-L40)
- [pdf_converter.py:1-30](file://backend/converters/pdf_converter.py#L1-L30)

**Section sources**
- [pdf_html.js:1-40](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.js#L1-L40)
- [pdf_html.css:1-20](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.css#L1-L20)
- [router.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L1-L40)
- [engine.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L1-L40)
- [pdf_converter.py:1-30](file://backend/converters/pdf_converter.py#L1-L30)
- [README.md:1-40](file://README.md#L1-L40)

## Core Components

### PDF-to-HTML Engine
The engine is the central processing unit for PDF-to-HTML conversion. Its responsibilities include:

- Opening and inspecting PDF documents using PyMuPDF.
- Detecting whether a PDF contains extractable text.
- Running an optional OCR pre-pass when Tesseract is available.
- Invoking LibreOffice headless to convert the PDF to HTML.
- Cleaning up raw HTML through structured post-processing.
- Reporting progress milestones compatible with the background job system.

Key behaviors:

| Behavior | Description |
|---|---|
| Password handling | Raises clear errors for missing or incorrect passwords before conversion begins. |
| Scanned PDF detection | Checks every page for text; if none exists, treats the PDF as scanned. |
| OCR fallback | Uses Tesseract to generate a searchable PDF overlay when available. |
| LibreOffice timeout | Enforces a 300-second subprocess timeout to avoid hanging on large or damaged PDFs. |
| Output discovery | Reads the generated HTML file from the temporary directory and decodes it as UTF-8. |
| Post-processing | Applies heading promotion, table reconstruction, short-fragment merging, and paragraph joining. |

**Section sources**
- [engine.py:41-120](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L41-L120)
- [engine.py:201-330](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L201-L330)
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)

### Backend Router
The router exposes two main endpoints:

| Endpoint | Method | Purpose | Request fields | Response |
|---|---|---|---|---|
| `/api/pdf/html/info` | POST | Return page count, file size, and a base64 JPEG thumbnail of the first page | `file`, `password` | JSON object with `page_count`, `file_size`, `thumbnail` |
| `/api/pdf/html/convert` | POST | Start an asynchronous PDF-to-HTML conversion job | `file`, `password`, `output_filename` | `job_id` with HTTP 202 Accepted |

The router delegates heavy work to the background job executor and updates progress through the shared job store. It normalizes output filenames so they always end with `.html`.

**Section sources**
- [router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L1-L130)

### Frontend UI
The frontend module implements a single-page conversion experience:

- Validates that selected files are PDFs.
- Displays a thumbnail preview of the first page.
- Shows a settings panel with page count, file size, optional output filename, and a Convert button.
- Submits the conversion request to the backend.
- Integrates with shared progress and notification systems.
- Handles teardown and reset when the user changes tools or removes the file.

The CSS focuses on drop-zone state, thumbnail framing, remove button styling, and color theming consistent with the broader ToolCEO interface.

**Section sources**
- [pdf_html.js:1-80](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.js#L1-L80)
- [pdf_html.js:81-200](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.js#L81-L200)
- [pdf_html.css:1-111](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.css#L1-L111)

### Shared PDF Converter
The shared converter also includes a Pandoc-based PDF-to-HTML function. This path is simpler and more direct than the LibreOffice path, but it does not include the same level of semantic post-processing implemented by the dedicated engine.

It requires Pandoc and produces standalone HTML. It is useful when Pandoc is available or when a lightweight conversion path is preferred.

**Section sources**
- [pdf_converter.py:1-120](file://backend/converters/pdf_converter.py#L1-L120)

## Architecture Overview
The PDF-to-HTML pipeline follows a layered architecture:

```mermaid
sequenceDiagram
    participant User as "User"
    participant Frontend as "pdf_html.js"
    participant Router as "FastAPI Router"
    participant JobStore as "Job Store"
    participant Worker as "Background Worker"
    participant Engine as "PDF → HTML Engine"
    participant PyMuPDF as "PyMuPDF"
    participant Tesseract as "Tesseract OCR"
    participant LibreOffice as "LibreOffice Headless"

    User->>Frontend: Select PDF
    Frontend->>Router: POST /api/pdf/html/info
    Router->>Engine: get_pdf_info()
    Engine->>PyMuPDF: Read PDF and render thumbnail
    PyMuPDF-->>Engine: Page metadata and image
    Engine-->>Router: {page_count, file_size, thumbnail}
    Router-->>Frontend: Metadata response

    User->>Frontend: Click Convert
    Frontend->>Router: POST /api/pdf/html/convert
    Router->>JobStore: Create job
    Router-->>Frontend: {job_id}

    Frontend->>Router: Poll progress via SSE
    Router->>JobStore: Get progress
    JobStore-->>Frontend: Progress percentage

    Router->>Worker: Execute convert_pdf_to_html()
    Worker->>Engine: convert_pdf_to_html(data, password, job_id)
    Engine->>PyMuPDF: Inspect pages and detect scanned PDF
    alt Scanned PDF and Tesseract available
        Engine->>Tesseract: OCR per page
        Tesseract-->>Engine: Searchable PDF bytes
    end
    Engine->>LibreOffice: soffice --headless --convert-to html
    LibreOffice-->>Engine: Raw HTML file
    Engine->>Engine: html_postprocess()
    Engine-->>Worker: Cleaned HTML bytes
    Worker->>JobStore: Mark job done with HTML output
```

**Diagram sources**
- [router.py:41-130](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L41-L130)
- [engine.py:201-330](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L201-L330)
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)

## Detailed Component Analysis

### Engine Processing Flow
The engine processes PDFs through a staged pipeline:

```mermaid
flowchart TD
    Start(["Start convert_pdf_to_html"]) --> OpenPDF["Open PDF with PyMuPDF"]
    OpenPDF --> CheckPassword{"Password required?"}
    CheckPassword -->|Yes| ValidatePassword["Validate password"]
    CheckPassword -->|No| DetectText["Detect extractable text"]
    ValidatePassword --> DetectText
    DetectText --> IsScanned{"Any page has text?"}
    IsScanned -->|No| TryOCR["Attempt Tesseract OCR pre-pass"]
    IsScanned -->|Yes| RunLibreOffice["Run LibreOffice conversion"]
    TryOCR --> OCRResult{"OCR available?"}
    OCRResult -->|Yes| UseOCRPDF["Use searchable PDF"]
    OCRResult -->|No| WarnNoOCR["Log scanned-without-OCR warning"]
    UseOCRPDF --> RunLibreOffice
    WarnNoOCR --> RunLibreOffice
    RunLibreOffice --> ReadOutput["Read generated HTML"]
    ReadOutput --> PostProcess["Apply HTML post-processing"]
    PostProcess --> Done(["Return cleaned HTML bytes"])
```

**Diagram sources**
- [engine.py:201-330](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L201-L330)

**Section sources**
- [engine.py:201-330](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L201-L330)

### HTML Post-Processing Pipeline
The post-processor improves LibreOffice’s raw output using four passes:

1. **Heading promotion:** Promotes numbered bold paragraphs such as `N. Text` to `<h2>` and `N.M Text` to `<h3>`, removing redundant bold wrappers.
2. **Table reconstruction:** Converts grids of consecutive same-width `<p>` elements into semantic `<table>` structures, detecting header rows through leading bold cells.
3. **Short-fragment merge:** Merges very short adjacent `<p>` fragments that belong to one inline flow, stopping at headings or tables.
4. **Paragraph join:** Joins continuation lines into a single paragraph when boundaries do not indicate new sentences or structural breaks.

```mermaid
flowchart TD
    Input["Raw LibreOffice HTML"] --> Pass1["Pass 1: Heading promotion"]
    Pass1 --> Pass2["Pass 2: Table reconstruction"]
    Pass2 --> Pass3["Pass 3: Short-fragment merge"]
    Pass3 --> Pass4["Pass 4: Paragraph join"]
    Pass4 --> Output["Cleaned HTML string"]
```

**Diagram sources**
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)

**Section sources**
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)

### Frontend Submission Flow
The frontend performs validation, displays metadata, and submits the conversion job:

```mermaid
sequenceDiagram
    participant UI as "pdf_html.js"
    participant DropZone as "Drop Zone"
    participant Renderer as "PDF Renderer"
    participant API as "/api/pdf/html/info"
    participant Convert as "/api/pdf/html/convert"

    UI->>DropZone: handlePdfHtmlFilePicked(file)
    DropZone->>Renderer: Get offline PDF info
    Renderer-->>UI: Page count and file size
    UI->>API: Upload PDF for thumbnail and metadata
    API-->>UI: {page_count, file_size, thumbnail}
    UI->>UI: Show settings panel
    UI->>Convert: Submit conversion job
    Convert-->>UI: {job_id}
```

**Diagram sources**
- [pdf_html.js:1-120](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.js#L1-L120)
- [router.py:60-130](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L60-L130)

**Section sources**
- [pdf_html.js:1-120](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.js#L1-L120)
- [router.py:60-130](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L60-L130)

## Supported Content Elements
The converter aims to preserve common document elements, although the quality depends heavily on how well the source PDF encodes structure.

| Element | Handling approach | Notes |
|---|---|---|
| Paragraphs | Detected as text blocks; post-processing merges continuation lines and short fragments. | Complex layouts may still produce fragmented paragraphs. |
| Headings | Heuristic promotion of numbered bold patterns to `<h2>` and `<h3>`. | Only works reliably when headings follow predictable numbering patterns. |
| Lists | Converted when LibreOffice recognizes list structure; otherwise may become plain text. | Unordered and ordered lists depend on PDF tagging. |
| Links | Preserved when link annotations map to hypertext content. | Navigation-only annotations may not become clickable links. |
| Images | Embedded images can be preserved; scanned PDFs require OCR for text. | Image resolution and embedding strategy depend on the PDF and conversion tool. |
| Tables | Reconstructed from grids of `<p>` elements when column consistency is detected. | Header detection relies on leading bold cells; irregular tables may not reconstruct perfectly. |
| Form fields | Not explicitly converted into interactive HTML form controls by this engine. | Form field data may appear as static text if present in the PDF content stream. |
| Annotations | General annotation metadata is not transformed into rich HTML features. | Some annotations may affect rendering but are not fully modeled as HTML elements. |
| Bookmarks | No explicit bookmark-to-HTML navigation mapping is implemented in this engine. | Navigation improvements would require additional parsing of PDF outline structures. |

**Section sources**
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)
- [router.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L1-L40)

## PDF-Specific Features
The engine handles several PDF-specific concerns:

- **Password protection:** Requires a password when the PDF is encrypted. Missing or incorrect passwords raise explicit errors before conversion starts.
- **Scanned PDFs:** Detected by scanning all pages for extractable text. If no text exists, the engine attempts OCR when Tesseract is available.
- **OCR pre-pass:** Renders each page to PNG, runs Tesseract, and builds a searchable PDF with an invisible text overlay before LibreOffice conversion.
- **Progress tracking:** Reports milestones for starting, scanned-PDF detection, OCR progress, LibreOffice conversion start, reading output, and completion.
- **Thumbnail generation:** Uses PyMuPDF to render the first page at increased resolution and encode it as a base64 JPEG.

```mermaid
stateDiagram-v2
    [*] --> Inspecting
    Inspecting --> TextAvailable : "Extractable text found"
    Inspecting --> ScannedDetected : "No extractable text"
    ScannedDetected --> OCRAttempt : "Tesseract available"
    ScannedDetected --> ConvertOriginal : "Tesseract unavailable"
    OCRAttempt --> ConvertingLibreOffice : "Searchable PDF ready"
    ConvertOriginal --> ConvertingLibreOffice : "Proceed without OCR"
    TextAvailable --> ConvertingLibreOffice
    ConvertingLibreOffice --> PostProcessing
    PostProcessing --> Complete
```

**Diagram sources**
- [engine.py:120-200](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L120-L200)
- [engine.py:201-330](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L201-L330)

**Section sources**
- [engine.py:120-200](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L120-L200)
- [engine.py:201-330](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L201-L330)

## HTML Generation and Styling Strategy
The primary HTML generation strategy uses LibreOffice headless because its PDF import filter understands layout geometry better than pure text extraction. However, LibreOffice does not understand semantic document structure, so the engine applies deterministic cleanup passes afterward.

### Generated HTML Characteristics
- The output is a standalone HTML document when using the Pandoc path.
- The LibreOffice path produces an HTML file whose body is cleaned by BeautifulSoup.
- Tables are given basic inline styles for borders, padding, collapse behavior, and width.
- Headings are promoted to semantic tags where patterns match.
- Fragmentation caused by PDF layout is reduced by merging and joining rules.

### CSS Strategy
The converter itself does not ship a complete stylesheet for rendered HTML. Instead:

- The tool UI uses scoped CSS variables and class prefixes to integrate with the global ToolCEO theme.
- The generated HTML should be consumed by a host application that supplies its own CSS.
- For best results, applications should apply accessible typography, responsive container rules, and semantic element styles.

```mermaid
graph LR
    RawHTML["LibreOffice Raw HTML"] --> Cleaner["BeautifulSoup Post-processor"]
    Cleaner --> SemanticHTML["Semantic HTML"]
    SemanticHTML --> HostApp["Host Web Application"]
    HostApp --> AppStyles["Application CSS"]
    AppStyles --> FinalPage["Readable Web Page"]
```

**Diagram sources**
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)
- [pdf_html.css:1-111](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.css#L1-L111)

**Section sources**
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)
- [pdf_html.css:1-111](file://frontend/tools/documents/pdf_convertor/pdf_html/pdf_html.css#L1-L111)

## Responsive and Accessibility Considerations
Because the converter outputs generic HTML, responsiveness and accessibility depend largely on how the consuming application renders the result.

Recommended practices:

- Wrap converted HTML in a responsive container that adapts to mobile, tablet, and desktop widths.
- Apply sensible default font sizes, line heights, and maximum content widths.
- Ensure headings form a logical hierarchy after post-processing.
- Provide captions or descriptions for images inserted during conversion.
- Make tables scrollable or responsive on small screens.
- Preserve link semantics and ensure keyboard navigation works.
- Avoid relying solely on visual layout cues; add accessible labels where needed.
- Test screen reader output because PDFs often lack proper roles and landmarks.

The current engine does not inject a full responsive stylesheet or comprehensive ARIA markup. Applications integrating converted HTML should treat the output as content that needs presentation-layer enhancement.

[No sources needed since this section provides general guidance]

## Use Cases and Examples

### Technical Documentation
Technical manuals often use numbered headings and structured sections. The engine’s heading promotion heuristic works best when headings follow patterns like `1. Introduction`, `2. Installation`, or `2.1 Prerequisites`. Tables in specifications, configuration matrices, or API reference material can be reconstructed when LibreOffice emits consistent grid-like paragraph groups.

Expected outcome:
- Numbered sections become `<h2>` or `<h3>`.
- Continuation lines are joined into readable paragraphs.
- Tables gain semantic structure when columns align consistently.
- Code snippets, diagrams, and complex layouts may need manual review.

### Articles and Publications
Articles benefit from paragraph merging and fragment reduction. If the PDF preserves text flows, the short-fragment merge and paragraph join passes reduce excessive `<p>` splits caused by PDF text boxes.

Expected outcome:
- Smoother prose.
- Fewer artificial line breaks.
- Better readability on narrow screens.

### Web Content Exported as PDF
Web content exported to PDF may lose original semantic structure. In such cases, the converter recovers some structure through heuristics but cannot fully restore the original DOM hierarchy.

Expected outcome:
- Basic headings and paragraphs may be recovered.
- Original component boundaries (cards, sidebars, footers) are usually flattened.
- Additional post-processing or human review may be necessary.

[No sources needed since this section describes conceptual usage scenarios]

## Challenges and Limitations

### Complex Layouts
PDFs are designed for fixed-layout rendering. Columns, floating elements, overlapping text boxes, and multi-column articles can cause:

- Broken paragraph order.
- Incorrect table detection.
- Mixed inline fragments.
- Misplaced images relative to surrounding text.

Mitigation:
- Prefer PDFs generated from structured sources.
- Review output for complex pages.
- Add application-level post-processing for known layout patterns.

### Embedded Fonts
If fonts are embedded but not recognized by the conversion stack, text may fall back to default fonts or render inconsistently. The engine reads text through PyMuPDF and relies on LibreOffice for layout conversion, so font availability affects both text extraction and visual fidelity.

### Mathematical Formulas
Mathematical notation is often represented as glyphs or vector graphics in PDFs. Unless the PDF carries semantic math markup or OCR can recover it, formulas may become images or unreadable text.

### Interactive Elements
Interactive PDF features such as form fields, JavaScript actions, annotations, bookmarks, and embedded media are not fully modeled by this converter:

- Form fields may become static text.
- Annotations are not converted into rich HTML widgets.
- Bookmarks are not automatically turned into HTML navigation.
- Embedded audio/video may not survive conversion.

**Section sources**
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)
- [router.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L1-L40)

## Customization and Integration Guide

### Using the Dedicated PDF-to-HTML Engine
For applications that want layout-aware conversion with post-processing:

1. Call the router endpoint `/api/pdf/html/convert` with the PDF file.
2. Optionally provide a password for encrypted PDFs.
3. Optionally supply an output filename ending in `.html`.
4. Poll progress through the background job system.
5. Download the final HTML artifact.

This path is appropriate when:

- You need LibreOffice’s layout understanding.
- You want heuristic heading and table recovery.
- You plan to style the output in your application.

### Using the Pandoc-Based Converter
The shared converter provides `pdf_to_html`, which invokes Pandoc directly. This is simpler but lacks the dedicated post-processing pipeline.

Use this path when:

- Pandoc is already installed.
- You prefer a direct conversion command.
- You do not need the custom heading/table heuristics.

### Styling Converted HTML
Recommended steps:

- Load the converted HTML into a sandboxed container.
- Apply a clean typographic baseline.
- Style headings, paragraphs, links, lists, and tables.
- Make tables horizontally scrollable on small screens.
- Set image max-width and height constraints.
- Add print styles if needed.
- Inject language and direction attributes if converting multilingual content.

### Extending the Engine
Potential extension points:

- Add support for converting PDF bookmarks into an HTML table of contents.
- Enhance table reconstruction with column-width analysis.
- Improve heading detection beyond numbered bold patterns.
- Extract form field metadata and render interactive controls.
- Normalize CSS classes instead of inline styles for easier theming.
- Add configurable thresholds for paragraph merging and fragment joining.

**Section sources**
- [router.py:60-130](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L60-L130)
- [pdf_converter.py:90-120](file://backend/converters/pdf_converter.py#L90-L120)
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)

## Dependency Analysis
The PDF-to-HTML feature depends on several libraries and external binaries:

| Dependency | Role | Availability |
|---|---|---|
| PyMuPDF (`fitz`) | PDF inspection, thumbnail generation, page iteration | Python package |
| LibreOffice | Layout-aware PDF-to-HTML conversion | External binary |
| Tesseract OCR | Optional OCR pre-pass for scanned PDFs | External binary |
| BeautifulSoup | HTML parsing and post-processing | Python package |
| Pandoc | Alternative PDF-to-HTML conversion path | External binary |
| FastAPI | Backend routing and JSON responses | Python framework |
| Background job executor | Asynchronous conversion execution | Internal backend module |

```mermaid
graph LR
    Router["Router"] --> Engine["PDF → HTML Engine"]
    Engine --> PyMuPDF["PyMuPDF"]
    Engine --> LibreOffice["LibreOffice"]
    Engine --> BeautifulSoup["BeautifulSoup"]
    Engine --> Tesseract["Tesseract"]
    SharedConverter["Shared Converter"] --> Pandoc["Pandoc"]
```

**Diagram sources**
- [router.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L1-L40)
- [engine.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L1-L40)
- [pdf_converter.py:1-30](file://backend/converters/pdf_converter.py#L1-L30)

**Section sources**
- [router.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L1-L40)
- [engine.py:1-40](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L1-L40)
- [pdf_converter.py:1-30](file://backend/converters/pdf_converter.py#L1-L30)

## Performance Considerations
The conversion process involves multiple potentially expensive stages:

- **PDF inspection:** Iterating pages with PyMuPDF is fast but scales with page count.
- **OCR pre-pass:** Rendering pages to PNG and running Tesseract is CPU-intensive and memory-heavy.
- **LibreOffice conversion:** Launching headless LibreOffice and converting complex PDFs can be slow.
- **HTML post-processing:** Parsing and modifying the DOM with BeautifulSoup adds overhead proportional to output size.

Optimization recommendations:

- Skip OCR for PDFs known to contain text.
- Limit concurrent conversions based on machine resources.
- Monitor LibreOffice timeouts for large or corrupted files.
- Cache thumbnails and metadata when the same PDF is processed repeatedly.
- Stream progress updates to keep the UI responsive.
- Consider batch preprocessing for known document families.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Error about missing LibreOffice | External binary not installed or not discoverable | Install LibreOffice and ensure it is accessible to the platform tools resolver. |
| Encrypted PDF rejected | Password missing or incorrect | Supply the correct password through the request. |
| Scanned PDF produces incomplete HTML | OCR not available or failed | Install Tesseract and required Python dependencies. |
| LibreOffice times out | Very large or corrupted PDF | Reduce complexity, split the PDF, or check file integrity. |
| No HTML output file produced | LibreOffice failed silently or returned unexpected output | Inspect logs and verify LibreOffice installation and permissions. |
| Beautiful Soup warnings | Post-processing skipped due to missing dependency | Install BeautifulSoup and lxml. |
| Frontend cannot reach backend | Local server not running or wrong address | Confirm the FastAPI service is running on the expected local address. |

Error propagation:

- The router catches `ValueError` exceptions and returns HTTP 422 responses.
- Other exceptions are wrapped as conversion errors in the job store.
- The engine raises `RuntimeError` for LibreOffice failures and timeouts.

**Section sources**
- [router.py:41-130](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L41-L130)
- [engine.py:201-330](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L201-L330)
- [engine.py:331-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L331-L542)

## Conclusion
The PDF-to-HTML capability in this project balances practical usability with realistic expectations about PDF limitations. The primary engine uses LibreOffice for layout-aware conversion and applies structured post-processing to improve semantic quality. The frontend provides a smooth local conversion workflow, and the backend integrates cleanly with background jobs and progress reporting.

For simple, structured PDFs, the converter can produce usable HTML suitable for further styling and integration. For complex layouts, mathematical content, scanned documents, or interactive PDFs, users should expect some loss of fidelity and consider additional post-processing, manual review, or domain-specific enhancements.

[No sources needed since this section summarizes without analyzing specific files]