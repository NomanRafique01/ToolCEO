# PDF Watermark

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_tools/water_mark/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/water_mark/router.py)
- [water_mark.js](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js)
- [water_mark.css](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css)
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
The PDF Watermark tool lets users preview and apply watermarks to every page of a PDF document. It supports:

- Text watermarks with font family, size, color, opacity, letter spacing, rotation, and precise percentage positioning.
- Image-based signatures or logos that can be treated as watermarks with transparency, scaling, and rotation.
- A visual drag-and-drop preview that matches backend rendering behavior.
- Asynchronous processing for large documents through the application’s job system.

The implementation is split between:

- A frontend editor that renders a high-definition first-page thumbnail and overlays a draggable watermark label.
- A backend engine that applies the selected watermark across all pages using PyMuPDF.
- A FastAPI router that validates uploads, returns preview metadata, and submits watermark jobs.

## Project Structure
The watermark feature lives under the PDF tools section of both the frontend and backend:

```mermaid
graph TB
  FE["Frontend<br/>tools/documents/pdf_tools/water_mark/"] --> API["Backend Router<br/>/pdf/watermark/*"]
  FE --> BE_ENGINE["Backend Engine<br/>watermark.apply_watermark()"]
  API --> BE_ENGINE
  BE_ENGINE --> PYMUPDF["PyMuPDF / fitz"]
  BE_ENGINE --> PIL["Pillow (image signature)"]
  API --> JOBS["Job Store & Executor"]
```

**Diagram sources**
- [water_mark.js:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L200)
- [router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [engine.py:1-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L356)

**Section sources**
- [water_mark.js:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L200)
- [water_mark.css:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L1-L200)
- [router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [engine.py:1-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L356)

## Core Components

### Frontend Watermark Editor
The frontend provides:

- A top bar with file metadata, output filename input, and an Apply button.
- A left preview column showing a high-definition JPEG thumbnail of the first PDF page.
- A draggable watermark label overlaid on the thumbnail.
- A right controls panel containing:
  - Text watermark input and preset buttons such as CONFIDENTIAL, DRAFT, SAMPLE, TOP SECRET, DO NOT COPY, and COPY.
  - Typography controls for font family, font size, color swatches, opacity, and letter spacing.
  - Signature addition controls allowing drawing or uploading a signature image, plus sign width percentage.
  - Rotation control via a rotate handle on the watermark label.
- Position tracking displayed as percentage coordinates near the preview.

Key behaviors include:

- Converting page points to screen pixels based on the rendered thumbnail width.
- Syncing label text, font, color, opacity, letter spacing, position, and rotation from the active options object.
- Rendering either plain text or an embedded signature image inside the overlay.
- Submitting watermark settings to the backend when the user clicks Apply.

**Section sources**
- [water_mark.js:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L200)
- [water_mark.js:201-450](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L201-L450)
- [water_mark.css:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L1-L200)
- [water_mark.css:201-450](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L201-L450)

### Backend Watermark Engine
The backend engine implements the actual watermark application:

- `WatermarkOptions` defines supported parameters: mode, text, font family, font size, color, opacity, angle, spacing, x/y percentages, signature data URL, and sign width percentage.
- Font resolution maps UI-friendly names such as Helvetica, Arial, Times New Roman, Courier New, and monospace to PyMuPDF Base-14 short names like `helv`, `tiro`, and `cour`.
- Color parsing converts hex colors into normalized RGB tuples.
- Text width calculation uses PyMuPDF text measurement, with fallback logic when fonts are unavailable.
- Text watermark insertion centers the watermark at the requested percentage coordinates, adjusts baseline offset to match CSS centering, applies rotation around the center point, and supports per-character spacing.
- Signature watermark preparation decodes a base64 data URL into an RGBA image, optionally reduces alpha based on opacity, rotates the image, and saves it as PNG.
- Signature insertion computes a centered rectangle based on width percentage and aspect ratio, then inserts the image as an overlay.
- `get_pdf_info` opens the PDF, checks encryption, counts pages, renders a 2x first-page JPEG thumbnail, and returns page count, file size, thumbnail data URI, and page dimensions.
- `apply_watermark` iterates over every page, applies the selected watermark, updates progress through the job store, and outputs a compressed PDF.

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L120)
- [engine.py:120-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L120-L200)
- [engine.py:201-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L201-L356)

### Backend Watermark Router
The router exposes two endpoints:

| Endpoint | Method | Purpose | Input | Output |
|---|---:|---|---|---|
| `/api/pdf/watermark/info` | POST | Return page count, file size, and a high-definition first-page thumbnail | PDF upload, optional password | JSON with page count, file size, thumbnail data URI, width, height |
| `/api/pdf/watermark/process` | POST | Apply watermark to all pages asynchronously | PDF upload, watermark options, optional password, optional output filename | Job ID with HTTP 202 Accepted |

Validation includes:

- Rejecting non-PDF uploads.
- Passing uploaded bytes to the engine.
- Wrapping engine execution in thread workers that update progress and mark jobs complete or failed.

**Section sources**
- [router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)

## Architecture Overview
The watermark workflow connects the frontend preview to backend rendering:

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend Watermark Editor"
    participant API as "FastAPI Router"
    participant JOB as "Job Executor"
    participant ENG as "Watermark Engine"
    participant PYPDF as "PyMuPDF"

    User->>FE: Select PDF
    FE->>API: POST /info
    API->>ENG: get_pdf_info(raw_bytes, password)
    ENG->>PYPDF: Open PDF and render first page
    PYPDF-->>ENG: Page metadata and thumbnail
    ENG-->>API: Page count, size, thumbnail
    API-->>FE: Preview metadata

    User->>FE: Configure watermark
    User->>FE: Click Apply
    FE->>API: POST /process with watermark options
    API->>JOB: Submit watermark job
    JOB->>ENG: apply_watermark(raw_bytes, options, password)
    ENG->>PYPDF: Draw watermark on every page
    PYPDF-->>ENG: Compressed PDF bytes
    ENG-->>JOB: Done result
    JOB-->>FE: Job completed with downloadable PDF
```

**Diagram sources**
- [router.py:60-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L60-L152)
- [engine.py:220-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L220-L356)
- [water_mark.js:201-450](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L201-L450)

## Detailed Component Analysis

### Watermark Application Capabilities

#### Text Watermarks
Text watermarks support:

- Custom text content.
- Font families mapped to PyMuPDF Base-14 fonts: Helvetica/Arial, Times New Roman, and Courier/Monospace.
- Font size within a safe range enforced by the backend.
- Hex color converted to RGB.
- Opacity clamped to a small positive minimum so watermarks remain visible.
- Letter spacing calculated per character when enabled.
- Rotation applied around the watermark center.
- Percentage-based horizontal and vertical positioning that matches the frontend preview.

Complexity considerations:

- Text width is computed using PyMuPDF; when unavailable, it falls back to an approximate estimate.
- When spacing is active, glyphs are drawn one by one to preserve spacing accuracy.
- If drawing fails for a specific font or page, the engine retries with a safe Base-14 Helvetica fallback before continuing.

#### Image Watermarks and Signatures
Image-based watermarks are implemented through the signature path:

- The frontend can embed a signature or logo as a base64 data URL.
- The backend decodes the data URL, converts it to RGBA, applies opacity to the alpha channel, and rotates the image.
- The image is saved as PNG and inserted into each page at the same percentage center as text watermarks.
- Width percentage determines the rendered width, while height is derived from the image aspect ratio.

This design makes it possible to use company logos as background watermarks by selecting a low opacity and moderate width percentage.

#### Positioning Across Pages
Positioning uses `(x_pct, y_pct)` as the center of the watermark:

- The frontend sets the label with left/top percentages and `translate(-50%, -50%)`.
- The backend converts percentages to page points and draws the watermark around that center.
- The same position is applied to every page, which is appropriate for consistent stamps such as CONFIDENTIAL, DRAFT, or organizational branding.

```mermaid
flowchart TD
    Start(["Start Page"]) --> PercentToPoints["Convert x_pct and y_pct to page points"]
    PercentToPoints --> ModeCheck{"Mode?"}
    ModeCheck -->|Text| ComputeWidth["Compute text width"]
    ModeCheck -->|Image| ComputeSize["Compute image width from percentage and aspect ratio"]
    ComputeWidth --> BaselineAdjust["Adjust baseline for visual centering"]
    ComputeSize --> TargetRect["Build centered target rectangle"]
    BaselineAdjust --> Rotate{"Rotation needed?"}
    TargetRect --> Insert["Insert watermark"]
    Rotate -->|Yes| ApplyRotation["Apply rotation around center"]
    Rotate -->|No| Insert
    ApplyRotation --> Insert
    Insert --> NextPage{"More pages?"}
    NextPage -->|Yes| Start
    NextPage -->|No| End(["Finish"])
```

**Diagram sources**
- [engine.py:60-120](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L60-L120)
- [engine.py:201-260](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L201-L260)
- [engine.py:260-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L260-L356)

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L200)
- [engine.py:201-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L201-L356)

### Frontend Interface Details

#### Text Input and Presets
The interface includes a text input field and preset badges for common watermark phrases. These presets allow quick selection of sensitive-document labels and work-in-progress indicators without manual typing.

#### Typography Controls
Typography controls provide:

- Font family selector.
- Font size slider.
- Color swatch palette.
- Opacity slider.
- Letter-spacing slider.

These map directly to the `WatermarkOptions` fields sent to the backend.

#### Signature and Logo Controls
The Add Sign area allows adding a drawn or imported signature image. The signer width percentage slider controls how wide the watermark image should be relative to the page width.

#### Position Selector and Drag Interaction
Positioning is primarily visual:

- Users drag the watermark label across the HD thumbnail.
- The label’s `left` and `top` percentages are updated.
- A position badge shows current `x_pct` and `y_pct`.
- Rotation is handled through a dedicated rotate handle.

**Section sources**
- [water_mark.js:201-450](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L201-L450)
- [water_mark.css:201-450](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L201-L450)

### Backend Processing Parameters

#### Styling Parameters
| Parameter | Meaning | Notes |
|---|---|---|
| `mode` | `text` or `sign` | Determines whether text or image watermark is used |
| `text` | Watermark text content | Required for text mode |
| `font_family` | Font alias | Mapped to PyMuPDF Base-14 font name |
| `font_size` | Point size | Clamped to a safe range |
| `color` | Hex color string | Converted to RGB |
| `opacity` | Transparency level | Clamped to a positive minimum |
| `angle` | Rotation angle | Degrees, with direction aligned to frontend rotation |
| `spacing` | Letter spacing | Applied per character |
| `x_pct` | Horizontal center percentage | Centered on page width |
| `y_pct` | Vertical center percentage | Centered on page height |
| `signature_data_url` | Base64 image data URL | Used for image watermark/signature mode |
| `sign_width_pct` | Image width percentage | Aspect ratio preserved |

#### Placement Algorithm
Placement follows this order:

1. Parse and clamp options.
2. Resolve font family.
3. Convert color to RGB.
4. Prepare signature image if required.
5. Iterate pages.
6. Compute center point from percentages.
7. For text: compute width, adjust baseline, apply rotation, insert.
8. For image: compute target rectangle, insert as overlay.
9. Update job progress after each page.
10. Compress and return the resulting PDF.

#### Page Application Strategy
The engine applies the same watermark to every page in the document. There is no per-page override or selective page application in the current implementation.

**Section sources**
- [engine.py:1-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L356)
- [router.py:80-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L80-L152)

## Dependency Analysis

```mermaid
graph LR
  WM_JS["water_mark.js"] --> CSS["water_mark.css"]
  WM_JS --> PROGRESS["Shared Progress Utilities"]
  WM_JS --> PDFRENDERER["Shared PDF Renderer"]
  WM_JS --> ROUTER["Router /api/pdf/watermark/*"]
  ROUTER --> ENGINE["engine.apply_watermark()"]
  ENGINE --> FITZ["PyMuPDF fitz"]
  ENGINE --> PIL["Pillow"]
  ROUTER --> JOBS["Job Store"]
```

**Diagram sources**
- [water_mark.js:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L200)
- [water_mark.css:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L1-L200)
- [router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [engine.py:1-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L356)

**Section sources**
- [router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [engine.py:1-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L356)

## Performance Considerations

### Large Documents
For large PDFs:

- The backend processes pages sequentially in a loop.
- Progress updates occur after each page, giving users feedback during long operations.
- The final PDF is compressed using garbage collection and deflate compression.

Recommendations:

- Prefer moderate font sizes and reasonable image widths to avoid oversized watermark objects.
- Use lower opacity and smaller image dimensions for background watermarks.
- Avoid extremely large signature images; scale them appropriately before embedding.

### Rendering Optimization Strategies
- The frontend requests a 2x-resolution JPEG thumbnail for the preview, balancing clarity and memory usage.
- The backend avoids unnecessary font loading by mapping to Base-14 fonts where possible.
- The engine uses a safe fallback font when text insertion fails for a particular page.
- Image watermarks are preprocessed into PNG with alpha applied once, rather than recalculating opacity per page.

### Memory Management During Watermark Processing
- The engine opens the input PDF, iterates pages, modifies the document in place, then serializes and closes it.
- Signature images are decoded into memory only when needed and saved to an in-memory buffer.
- The router reads the entire upload into memory before passing it to the engine.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Unsupported Image Formats
Symptoms:

- Signature image cannot be decoded.
- Error message indicating the signature image could not be opened.

Causes:

- Invalid base64 encoding.
- Unsupported or corrupted image format.
- Missing or malformed data URL prefix.

Resolution:

- Ensure the signature image is a valid PNG or other Pillow-supported format.
- Verify the data URL contains proper base64 content.
- Resave or resize the image if it is too large or corrupted.

**Section sources**
- [engine.py:120-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L120-L200)

### Font Loading Issues
Symptoms:

- Text watermark does not render as expected.
- Fallback Helvetica is used instead of the chosen font.

Causes:

- Unknown font family alias.
- Missing custom font files.
- PyMuPDF unable to measure text length.

Resolution:

- Use supported font aliases: Helvetica/Arial, Times New Roman, or Courier/Monospace.
- Allow the engine’s Base-14 fallback to apply automatically.
- Avoid unsupported custom fonts unless they are explicitly registered with PyMuPDF.

**Section sources**
- [engine.py:20-60](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L20-L60)
- [engine.py:60-120](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L60-L120)

### Password-Protected PDFs
Symptoms:

- Error indicating the PDF is password protected.
- Authentication failure after providing a password.

Resolution:

- Provide the correct password through the info endpoint and process endpoint.
- Confirm the PDF is readable by PyMuPDF.

**Section sources**
- [engine.py:220-260](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L220-L260)
- [router.py:60-100](file://backend/tools/documents/pdf_tools/water_mark/router.py#L60-L100)

### Invalid PDF Uploads
Symptoms:

- HTTP error indicating invalid file format.

Resolution:

- Upload a `.pdf` file or a file with MIME type `application/pdf`.
- Do not rename non-PDF files with a `.pdf` extension.

**Section sources**
- [router.py:40-60](file://backend/tools/documents/pdf_tools/water_mark/router.py#L40-L60)

### Watermark Application Failures
Symptoms:

- Specific page fails to render the watermark.
- Text watermark appears but with unexpected spacing or alignment.

Resolution:

- Reduce complexity: remove extreme letter spacing or very large angles temporarily.
- Switch to a simpler font such as Helvetica.
- Verify that the watermark position is within bounds and not outside the page area.
- Check job status and logs for unexpected errors reported by the job executor.

**Section sources**
- [engine.py:260-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L260-L356)
- [router.py:100-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L100-L152)

## Practical Examples

### Adding CONFIDENTIAL Overlays to Sensitive Documents
Recommended settings:

- Text: CONFIDENTIAL
- Font family: Helvetica/Arial
- Font size: medium to large depending on page size
- Color: red or dark gray
- Opacity: moderate transparency
- Angle: diagonal rotation for visibility
- Position: center or repeated pattern if needed

This produces a clear legal or confidentiality indicator suitable for internal and external sensitive documents.

### Applying Company Logos as Subtle Background Watermarks
Recommended settings:

- Mode: sign
- Signature data URL: company logo encoded as base64
- Opacity: low to create a subtle background effect
- Sign width percentage: moderate percentage to avoid overwhelming content
- Position: center or repeated placement strategy

This creates a branded watermark that identifies ownership without obscuring document content.

### Creating Draft Indicators for Work-in-Progress Files
Recommended settings:

- Text: DRAFT
- Font family: Helvetica/Arial or Monospace
- Color: gray or brand-appropriate light color
- Opacity: low to moderate
- Angle: rotated for visual distinction
- Position: center or corner depending on document style

This helps distinguish drafts from finalized versions.

[No sources needed since this section provides practical guidance]

## Conclusion
The PDF Watermark tool provides a complete end-to-end solution for applying watermarks to PDF documents. Its frontend offers an intuitive drag-and-drop preview with rich styling controls, while its backend reliably applies text and image watermarks across every page using PyMuPDF. The router integrates validation, preview metadata, and asynchronous job processing.

For best results:

- Choose fonts supported by PyMuPDF Base-14 mappings.
- Keep image watermarks reasonably sized and transparent for background use.
- Monitor job progress for large documents.
- Handle password-protected PDFs by supplying the correct credentials.
- Fall back to simple fonts and positions when encountering rendering issues.