# PDF Watermarker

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
The ToolCEO PDF Watermarker is a feature that lets you overlay branding, confidentiality markings, or copyright notices on PDF documents. It supports two watermark modes:

- **Text watermark**: configure text content, font family, font size, color, opacity, letter spacing, rotation angle, and center position.
- **Signature watermark**: draw or type a signature, then place it like an image watermark with configurable width percentage.

The tool provides an interactive preview: the first page of the uploaded PDF is rendered at high resolution, and you can drag the watermark label to set its position and rotate it using an on-page handle. When you apply the watermark, the backend processes every page and returns a new PDF file.

This documentation explains how to use the interface, what processing parameters are supported, how text and image watermarks are rendered, and how to troubleshoot common issues such as visibility problems, positioning conflicts, or quality loss.

## Project Structure
The PDF Watermarker spans frontend and backend components:

| Area | Responsibility | Key Files |
|---|---|---|
| Frontend UI | Viewer, controls, drag-and-drop positioning, signature drawing, job submission | `frontend/tools/documents/pdf_tools/water_mark/water_mark.js`, `frontend/tools/documents/pdf_tools/water_mark/water_mark.css` |
| Backend API | File validation, PDF info endpoint, async watermark job submission | `backend/tools/documents/pdf_tools/water_mark/router.py` |
| Watermark Engine | Text rendering, signature preparation, page iteration, output generation | `backend/tools/documents/pdf_tools/water_mark/engine.py` |

```mermaid
graph TB
    subgraph "Frontend"
        WMJS["water_mark.js<br/>UI, preview, drag, submit"]
        WMCSS["water_mark.css<br/>Viewer layout, controls, styles"]
    end

    subgraph "Backend"
        ROUTER["router.py<br/>FastAPI endpoints"]
        ENGINE["engine.py<br/>PyMuPDF watermark engine"]
    end

    WMJS --> ROUTER
    WMCSS -.-> WMJS
    ROUTER --> ENGINE
```

**Diagram sources**
- [water_mark.js:1-100](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L100)
- [water_mark.css:1-120](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L1-L120)
- [router.py:1-40](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L40)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L30)

**Section sources**
- [water_mark.js:1-100](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L100)
- [water_mark.css:1-120](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L1-L120)
- [router.py:1-40](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L40)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L30)

## Core Components
The watermarker has four main parts:

1. **Watermark options model**
   - Defines default values for mode, text, font family, font size, color, opacity, angle, spacing, position, signature data URL, and signature width percentage.

2. **Interactive preview**
   - Renders the first PDF page at 2x scale.
   - Displays a draggable watermark label whose style mirrors the final backend rendering.
   - Supports dragging to set center position and rotating through a small handle.

3. **Configuration panel**
   - Text input and presets.
   - Typography controls: font family, font size slider.
   - Color swatches.
   - Opacity and letter-spacing sliders.
   - Signature insertion and sign-size control.

4. **Backend processing pipeline**
   - Validates PDF uploads.
   - Returns page count, file size, thumbnail, and page dimensions.
   - Submits an asynchronous watermark job.
   - Iterates over pages and applies either text or signature watermarks.

**Section sources**
- [engine.py:31-80](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L31-L80)
- [water_mark.js:200-350](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L200-L350)
- [water_mark.css:200-380](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L200-L380)
- [router.py:41-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L41-L152)

## Architecture Overview
The watermark flow starts in the frontend viewer and ends with a processed PDF returned by the backend.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Frontend as "water_mark.js"
    participant Router as "router.py"
    participant Engine as "engine.py"
    participant JobStore as "Job Store"

    User->>Frontend: Upload PDF
    Frontend->>Router: POST /api/pdf/watermark/info
    Router->>Engine: get_pdf_info(raw_bytes, password)
    Engine-->>Router: {page_count, file_size, thumbnail, width, height}
    Router-->>Frontend: JSON response

    User->>Frontend: Configure watermark
    User->>Frontend: Drag and rotate preview label
    User->>Frontend: Click Apply & Save
    Frontend->>Router: POST /api/pdf/watermark/process
    Router->>JobStore: create_job()
    Router->>JobStore: submit(_run_job)
    JobStore->>Engine: apply_watermark(raw_bytes, options, password, job_id)
    Engine->>Engine: Render watermark on each page
    Engine-->>JobStore: set_progress(), set_done()
    JobStore-->>Frontend: Polling result
```

**Diagram sources**
- [router.py:63-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L63-L152)
- [engine.py:228-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L228-L356)
- [water_mark.js:200-350](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L200-L350)

## Detailed Component Analysis

### Watermark Options Model
The watermark configuration is modeled as a structured options object. Defaults include:

| Option | Default Meaning | Behavior |
|---|---|---|
| `mode` | `"text"` | Switches between text and signature watermarking. |
| `text` | Empty string | Used when mode is text; defaults to `"WATERMARK"` during backend processing if empty. |
| `font_family` | `"helv"` | Maps to PyMuPDF Base-14 fonts such as Helvetica, Times, or Courier. |
| `font_size` | `48` | Clamped between 6 and 200 points during processing. |
| `color` | Red hex value | Converted to normalized RGB before rendering. |
| `opacity` | `0.73` | Clamped between 0.01 and 1.0. |
| `angle` | `-45` degrees | Positive frontend rotation maps to clockwise visual rotation; backend negates for PyMuPDF. |
| `spacing` | `0` | Letter spacing applied between characters. |
| `x_pct` | `50` | Horizontal center position as a percentage of page width. |
| `y_pct` | `50` | Vertical center position as a percentage of page height. |
| `signature_data_url` | Empty | Base64 PNG signature image used in signature mode. |
| `sign_width_pct` | `34` | Image width as a percentage of page width. |

**Section sources**
- [engine.py:31-80](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L31-L80)
- [water_mark.js:17-35](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L17-L35)
- [router.py:105-145](file://backend/tools/documents/pdf_tools/water_mark/router.py#L105-L145)

### Frontend Interface: Text Watermark Configuration
The left side of the editor shows a high-resolution preview of the first PDF page. The right side contains configuration controls.

Key interface elements:

| Control | Purpose | Notes |
|---|---|---|
| Watermark text input | Enter custom watermark text | Accepts up to 80 characters. |
| Preset badges | Quickly select common stamps | Includes CONFIDENTIAL, DRAFT, SAMPLE, TOP SECRET, DO NOT COPY, COPY. |
| Font family selector | Choose Helvetica/Arial, Times New Roman, or Courier New | Mapped to Base-14 fonts on the backend. |
| Font size slider | Adjust watermark size | Displayed as pixels in the preview; converted to points during processing. |
| Color swatches | Choose watermark color | Includes red, blue, green, black, grey, purple, orange, white. |
| Opacity slider | Control transparency | Range from 5% to 100%. |
| Letter spacing slider | Adjust spacing between characters | Range from negative to positive pixel spacing. |
| Position badge | Shows current center coordinates | Updates as you drag the watermark. |

```mermaid
flowchart TD
    Start(["Open Watermark Editor"]) --> LoadPdf["Upload PDF"]
    LoadPdf --> Preview["Render HD Page 1 Thumbnail"]
    Preview --> ConfigureText["Enter or Select Watermark Text"]
    ConfigureText --> ConfigureTypography["Choose Font Family and Size"]
    ConfigureTypography --> ConfigureColor["Select Color"]
    ConfigureColor --> ConfigureOpacity["Adjust Opacity"]
    ConfigureOpacity --> ConfigureSpacing["Adjust Letter Spacing"]
    ConfigureSpacing --> DragPosition["Drag Label to Desired Center Position"]
    DragPosition --> RotateAngle["Rotate Using Handle"]
    RotateAngle --> ReviewPreview["Review Draggable Preview"]
```

**Diagram sources**
- [water_mark.js:200-556](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L200-L556)
- [water_mark.css:200-600](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L200-L600)

**Section sources**
- [water_mark.js:200-556](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L200-L556)
- [water_mark.css:200-600](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L200-L600)

### Frontend Interface: Signature Watermark Configuration
The signature workflow lets you insert a drawn or typed signature instead of text.

Key elements:

| Control | Purpose | Notes |
|---|---|---|
| Add Sign button | Opens signature designer | Allows drawing or inserting a typed name. |
| Name helper | Optional typed name field | Can be inserted into the canvas. |
| Ink color picker | Sets signature pen color | Defaults to black. |
| Stroke slider | Controls pen thickness | Range from 1 to 9 pixels. |
| Canvas | Drawing area | Fixed large canvas sized for comfortable signing. |
| Insert Signature button | Confirms signature | Converts canvas drawing to a PNG data URL. |
| Sign Size slider | Controls signature width percentage | Range from 12% to 70%. |

When a signature is active, the preview label displays the signature image instead of text. The backend prepares this image as a rotated RGBA PNG and overlays it on every page.

```mermaid
flowchart TD
    OpenDesigner["Click Add Sign"] --> DesignCanvas["Draw or Type Signature"]
    DesignCanvas --> CustomizePen["Set Ink Color and Stroke Width"]
    CustomizePen --> Confirm["Insert Signature"]
    Confirm --> SetSignSize["Adjust Sign Size Percentage"]
    SetSignSize --> PreviewSign["Show Signature in Draggable Label"]
    PreviewSign --> Submit["Apply Watermark"]
```

**Diagram sources**
- [water_mark.js:350-556](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L350-L556)

**Section sources**
- [water_mark.js:350-556](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L350-L556)

### Backend Processing Logic

#### PDF Info Endpoint
Before applying a watermark, the frontend requests metadata about the PDF:

- Page count
- Original file size
- High-definition first-page thumbnail
- Page width and height

This helps the frontend render the correct-sized preview and compute accurate percentage positions.

#### Watermark Processing Endpoint
The processing endpoint accepts form fields matching the watermark options model. It validates the upload, creates a background job, and immediately returns a job ID. Progress updates are delivered through the shared job system.

```mermaid
flowchart TD
    Request["POST /api/pdf/watermark/process"] --> Validate["Validate PDF Upload"]
    Validate --> ReadFile["Read Uploaded Bytes"]
    ReadFile --> BuildOptions["Build WatermarkOptions"]
    BuildOptions --> CreateJob["Create Background Job"]
    CreateJob --> SubmitJob["Submit Worker Task"]
    SubmitJob --> ReturnJobId["Return job_id with 202 Accepted"]
```

**Diagram sources**
- [router.py:63-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L63-L152)

**Section sources**
- [router.py:63-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L63-L152)

### Watermark Rendering Engine

#### Text Watermark Rendering
Text watermarks are centered on the configured `(x_pct, y_pct)` coordinate. The engine:

1. Resolves the requested font family to a PyMuPDF Base-14 short name.
2. Parses the hex color into normalized RGB.
3. Clamps opacity, font size, and other numeric parameters.
4. Computes text width including letter spacing.
5. Calculates baseline position so the visual center matches the CSS-style preview.
6. Applies rotation around the center pivot point.
7. Draws individual characters when spacing is non-zero to match preview behavior.
8. Falls back to plain centered Helvetica if per-glyph rendering fails.

Important limitations:

- The engine applies the same watermark to **every page**.
- There is no built-in repetition pattern grid.
- There is no page-specific application rule beyond iterating all pages.
- Watermark layer ordering uses PyMuPDF’s overlay behavior.

```mermaid
flowchart TD
    StartPage["For Each Page"] --> ResolveFont["Resolve Font Family"]
    ResolveFont --> ParseColor["Parse Hex Color"]
    ParseColor --> ClampParams["Clamp Numeric Parameters"]
    ClampParams --> ComputeWidth["Compute Text Width With Spacing"]
    ComputeWidth --> ComputeCenter["Compute Center From Percentages"]
    ComputeCenter --> DrawGlyphs{"Letter Spacing Applied?"}
    DrawGlyphs -->|Yes| GlyphLoop["Draw Characters One By One"]
    DrawGlyphs -->|No| DrawText["Draw Full Text String"]
    GlyphLoop --> NextPage["Next Page"]
    DrawText --> NextPage
```

**Diagram sources**
- [engine.py:81-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L81-L200)
- [engine.py:228-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L228-L356)

#### Signature Watermark Rendering
Signature watermarks are treated as images:

1. Decode the base64 signature data URL.
2. Open it as a Pillow RGBA image.
3. Apply additional alpha scaling based on the configured opacity.
4. Rotate the image to match the configured angle.
5. Convert to PNG bytes.
6. Compute target rectangle from page width and `sign_width_pct`.
7. Insert the image centered at `(x_pct, y_pct)` with proportional scaling.

```mermaid
flowchart TD
    StartSig["Signature Mode"] --> DecodeDataUrl["Decode Data URL"]
    DecodeDataUrl --> OpenImage["Open As RGBA Image"]
    OpenImage --> ApplyAlpha["Apply Opacity Scaling"]
    ApplyAlpha --> RotateImage["Rotate Image"]
    RotateImage --> ToPng["Encode As PNG"]
    ToPng --> ComputeRect["Compute Target Rectangle From Width Percentage"]
    ComputeRect --> InsertImage["Insert Overlay Image"]
```

**Diagram sources**
- [engine.py:176-227](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L176-L227)
- [engine.py:201-227](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L201-L227)

**Section sources**
- [engine.py:81-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L81-L200)
- [engine.py:201-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L201-L356)

### Output Filename Handling
The frontend allows users to enter an output filename. If none is provided, it derives a name from the original file plus a watermark suffix. The backend ensures the output ends with `.pdf`.

| Input Behavior | Result |
|---|---|
| No filename provided | Backend uses a default watermark filename and appends `.pdf`. |
| Filename without `.pdf` | Backend appends `.pdf`. |
| Filename ending with `.pdf` | Backend preserves the filename. |

**Section sources**
- [water_mark.js:200-350](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L200-L350)
- [router.py:120-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L120-L152)

## Dependency Analysis

```mermaid
graph LR
    Frontend["water_mark.js"] --> Styles["water_mark.css"]
    Frontend --> Api["router.py"]
    Api --> Engine["engine.py"]
    Engine --> PyMuPDF["PyMuPDF fitz"]
    Engine --> Pillow["Pillow Image"]
```

**Diagram sources**
- [water_mark.js:1-100](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L100)
- [water_mark.css:1-120](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L1-L120)
- [router.py:1-40](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L40)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L30)

Coupling and responsibilities:

- The frontend owns UI state, preview interaction, and job submission.
- The router owns HTTP contracts, validation, and job dispatch.
- The engine owns document parsing, watermark rendering, and byte output.
- External libraries:
  - PyMuPDF handles PDF reading, page manipulation, text insertion, image insertion, and PDF serialization.
  - Pillow handles signature image decoding, alpha adjustment, rotation, and PNG encoding.

Potential coupling risks:

- Frontend and backend share many parameter names (`mode`, `font_family`, `font_size`, `color`, `opacity`, `angle`, `spacing`, `x_pct`, `y_pct`, `signature_data_url`, `sign_width_pct`). Changes must stay synchronized.
- Rotation direction differs between CSS, frontend JavaScript, Pillow, and PyMuPDF, requiring careful sign handling.

**Section sources**
- [water_mark.js:17-35](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L17-L35)
- [router.py:105-145](file://backend/tools/documents/pdf_tools/water_mark/router.py#L105-L145)
- [engine.py:31-80](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L31-L80)

## Performance Considerations

### Large Document Sets
The engine iterates over every page and renders the watermark once per page. For very large PDFs:

- Expect processing time to grow linearly with page count.
- Avoid excessive font sizes, extreme letter spacing, or complex signatures unless necessary.
- Use moderate opacity and reasonable image widths for signature watermarks.

### Rendering Optimization Techniques
The implementation already includes several performance-friendly behaviors:

- Page progress updates allow long-running jobs to report status.
- Final PDF output uses garbage collection level 4 and deflate compression.
- Signature images are preprocessed once, not per page.
- Fallback text rendering avoids repeated glyph-loop failures by falling back to plain centered text.

Recommended practices:

- Keep signature images reasonably sized before uploading.
- Avoid extremely large font sizes for dense documents.
- Prefer subtle colors and moderate opacity for confidential marks rather than fully opaque bold text.
- Batch watermarking tasks if integrating with automation pipelines.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Watermark Is Not Visible
Possible causes:

- Opacity too low.
- Color blends with the underlying page content.
- Position places the watermark outside visible page bounds.
- Page background or existing content covers the watermark layer.

Recommended fixes:

- Increase opacity.
- Choose a contrasting color.
- Move the watermark toward the center or away from dense content.
- Test different angles to avoid overlap with important text.

**Section sources**
- [engine.py:121-175](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L121-L175)
- [water_mark.css:420-520](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.css#L420-L520)

### Watermark Position Looks Wrong
Possible causes:

- Preview scaling differences.
- Dragging outside the visible image area.
- Misunderstanding that percentages refer to the page center, not the top-left corner.

Recommended fixes:

- Use the position badge to verify approximate coordinates.
- Drag carefully inside the HD preview.
- Remember that `(50%, 50%)` centers the watermark on the page.

**Section sources**
- [water_mark.js:350-556](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L350-L556)

### Signature Quality Drops
Possible causes:

- Very small source image being scaled up.
- Excessive rotation or aggressive resizing.
- Repeated alpha adjustments reducing sharpness.

Recommended fixes:

- Start with a high-quality PNG signature.
- Avoid extremely large sign-width percentages.
- Keep rotation modest unless required.

**Section sources**
- [engine.py:176-227](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L176-L227)

### Rotation Direction Feels Inverted
The frontend rotates clockwise visually. The backend negates the angle because PyMuPDF uses counter-clockwise rotation. This design keeps the preview and output aligned.

Recommended approach:

- Use the on-page rotate handle for intuitive clockwise rotation.
- Do not manually override rotation unless you understand the frontend-backend sign convention.

**Section sources**
- [engine.py:121-175](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L121-L175)
- [water_mark.js:350-556](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L350-L556)

### Password-Protected PDFs Fail
The backend requires a valid password for encrypted PDFs. If authentication fails, processing stops early.

Recommended fixes:

- Provide the correct password.
- Test the PDF separately to confirm it opens.
- Check error messages returned by the info or process endpoints.

**Section sources**
- [engine.py:228-260](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L228-L260)
- [router.py:85-115](file://backend/tools/documents/pdf_tools/water_mark/router.py#L85-L115)

### Existing PDF Content Conflicts With Watermark
The watermark is overlaid onto every page. There is no automatic conflict detection or page-specific rules.

Recommended strategies:

- Place the watermark in less critical areas.
- Reduce opacity for confidentiality marks.
- Use diagonal rotation to avoid overlapping tables or forms.
- Manually adjust position per document family if needed.

**Section sources**
- [engine.py:228-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L228-L356)

## Conclusion
ToolCEO’s PDF Watermarker combines a visual, drag-and-drop preview with a robust backend renderer. Users can apply text or signature watermarks for branding, confidentiality, or protection purposes. The key strengths are:

- Interactive preview that closely matches backend output.
- Clear configuration controls for text, typography, color, opacity, spacing, rotation, and positioning.
- Signature support with drawing, typing, and placement controls.
- Reliable page-by-page rendering using PyMuPDF.

Current limitations include single-mode application across all pages, no automatic repetition grid, and no page-specific watermark rules. For advanced workflows, combine multiple watermark passes or integrate external automation around the existing job-based API.

[No sources needed since this section summarizes without analyzing specific files]