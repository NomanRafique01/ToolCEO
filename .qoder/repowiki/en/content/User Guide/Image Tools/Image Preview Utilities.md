# Image Preview Utilities

<cite>
**Referenced Files in This Document**   
- [image_preview.js](file://frontend/tools/images/image_preview.js)
- [image_preview.css](file://frontend/tools/images/image_preview.css)
- [dropzone.js](file://frontend/scripts/dropzone.js)
- [images.js](file://frontend/scripts/images.js)
- [mobile_upload.js](file://frontend/mobile/mobile_upload.js)
- [index.html](file://frontend/index.html)
- [jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [image_compressor.js](file://frontend/tools/images/image_compressor/image_compressor.js)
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
9. [Accessibility and Browser Compatibility](#accessibility-and-browser-compatibility)
10. [Conclusion](#conclusion)

## Introduction
This document explains ToolCEO’s image preview and utility components that power interactive image viewing, analysis, and manipulation across the Images category. It covers:

- The shared preview system used by top-level image tools.
- Dropzone integration for drag-and-drop and file-input handling.
- Multi-file upload support through per-tool queues.
- Real-time validation of accepted image formats.
- Basic metadata display such as filename, size, format label, and browser-detected dimensions.
- Mobile transfer behavior and camera/gallery selection.
- Performance, accessibility, and troubleshooting guidance.

The preview system is intentionally local: it creates a temporary object URL from the selected `File` and renders it inside the drop zone without uploading to the backend. Actual conversion or processing logic remains in each tool module.

## Project Structure
Image-related UI code lives under `frontend/tools/images`, with routing and event wiring centralized in `frontend/scripts`.

```mermaid
graph TB
  A["index.html<br/>loads app stylesheets"] --> B["dropzone.js<br/>global file input + drag-drop handler"]
  B --> C["image_preview.js<br/>shared image preview for Images tools"]
  B --> D["jpg_convertor.js<br/>multi-JPG queue"]
  B --> E["image_compressor.js<br/>multi-image compressor queue"]
  B --> F["tools/<format>/convertor/*.js<br/>per-format handlers"]
  C --> G["image_preview.css<br/>thumbnail card styling"]
  B --> H["mobile_upload.js<br/>phone transfer page"]
  I["images.js<br/>Images category cards & sub-tools"] --> B
```

**Diagram sources**
- [index.html:1-200](file://frontend/index.html#L1-L200)
- [dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)
- [image_preview.css:1-140](file://frontend/tools/images/image_preview.css#L1-L140)
- [jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)
- [images.js:1-200](file://frontend/scripts/images.js#L1-L200)

**Section sources**
- [index.html:1-200](file://frontend/index.html#L1-L200)
- [images.js:1-200](file://frontend/scripts/images.js#L1-L200)

## Core Components

### Shared Image Preview Module
The shared preview module provides:

- A registry of supported image tool IDs and prefixes.
- An extension whitelist for JPG, JPEG, PNG, WEBP, GIF, BMP, TIFF/TIF, and SVG.
- Safe escaping for user-provided filenames.
- Human-readable size formatting.
- Creation and removal of a compact thumbnail card in the drop zone.
- Automatic revocation of blob URLs to prevent memory leaks.

It exposes three main entry points:

| Export | Purpose |
|---|---|
| `isImageTool(toolId)` | Returns whether a tool belongs to the Images category. |
| `handleImageFilePicked(file)` | Validates the file, builds a preview, and injects it into the drop zone. |
| `removeImagePreview()` | Removes preview DOM nodes and reclaims the object URL. |

Key behaviors:

- Invalid extensions trigger a warning notification instead of rendering a preview.
- The preview uses an `<img>` element with `object-fit: cover` inside a fixed-size frame.
- The remove button clears the preview and restores the active tool state.
- The current object URL is stored in module state so it can be revoked before replacing or removing the preview.

**Section sources**
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)

### Dropzone Integration
The global dropzone module wires up:

- Drag-over and drag-leave visual feedback.
- Click-to-browse file input behavior.
- Drop handling with tool-selection guards.
- Routing of picked files to the appropriate tool handler.
- Background job progress, download cards, and error displays.

For images, it imports the shared preview module and per-format converters. The import path shows how the shared preview integrates with the rest of the application:

- `isImageTool` determines whether a dropped image should use the shared preview.
- `handleImageCompressorFilesPicked` intercepts the special image compressor flow before the generic image preview fallback.
- Per-format handlers like `handleJpgPngFilePicked`, `handlePngWebpFilePicked`, and others receive the file(s) after the dropzone validates them.

The dropzone also tracks whether a tool should append additional files rather than replace the current selection. Image conversion tools generally support appending more files to their queue.

**Section sources**
- [dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [dropzone.js:200-500](file://frontend/scripts/dropzone.js#L200-L500)

### Multi-File Upload Queues
Some image tools manage explicit queues:

| Tool | Queue behavior |
|---|---|
| JPG conversion tools | Renders a horizontal thumbnail strip, supports adding more files, and sends single files directly or archives for multiple files. |
| Image compressor | Builds a thumbnail strip, limits rendered cards, batches rendering, detects binary format signatures, and sends compressed results to the backend. |

These modules keep internal arrays of queued items, generate thumbnails using either `createImageBitmap` or `FileReader`, and provide teardown functions that revoke preview URLs and clear DOM elements.

**Section sources**
- [jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)

### Mobile Transfer and Camera/Gallery Selection
The mobile transfer page adapts its UI based on the active tool theme. It:

- Reads embedded theme data including tool name, color, tag, icon, and allowed extensions.
- Detects whether the current tool supports image uploads.
- Shows or hides the camera capture option accordingly.
- Configures the gallery picker to allow multiple files when supported.
- Applies accept attributes and format hints dynamically.

Supported raster image extensions include common web and mobile formats such as JPG, PNG, WEBP, HEIC/HEIF, AVIF, BMP, TIFF/TIF, and GIF.

**Section sources**
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

## Architecture Overview

### File Pick Flow for Images
```mermaid
sequenceDiagram
  participant User as "User"
  participant Dropzone as "dropzone.js"
  participant Preview as "image_preview.js"
  participant Tool as "Per-format converter"
  participant Mobile as "mobile_upload.js"

  User->>Dropzone: Drop or select image file
  Dropzone->>Dropzone: Resolve active tool and route
  Dropzone->>Tool: Try specific handler first
  alt Image compressor
    Tool-->>Dropzone: Handle multi-image queue
  else Generic image tool
    Dropzone->>Preview: handleImageFilePicked(file)
    Preview->>Preview: Validate extension and escape filename
    Preview->>Preview: Create object URL
    Preview->>Dropzone: Inject thumbnail card into drop zone
  end
  Note over Mobile: Mobile transfer page independently<br/>detects image support and shows camera/gallery controls
```

**Diagram sources**
- [dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

### Preview Card Composition
```mermaid
flowchart TD
  Start(["File passed to handleImageFilePicked"]) --> ValidateExt["Validate file extension"]
  ValidateExt --> Valid{"Extension accepted?"}
  Valid -->|No| Notify["Show invalid format warning"]
  Valid -->|Yes| ClearState["Reset drop-zone content and previous preview"]
  ClearState --> RevokeUrl["Revoke previous object URL if present"]
  RevokeUrl --> CreateUrl["Create blob object URL"]
  CreateUrl --> BuildCard["Build thumbnail card DOM"]
  BuildCard --> AppendZone["Append card to drop zone"]
  AppendZone --> AttachRemove["Attach remove button listener"]
  AttachRemove --> End(["Preview ready"])
  Notify --> End
```

**Diagram sources**
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)

## Detailed Component Analysis

### Shared Image Preview: Data Model and State
The preview module maintains minimal state:

| Item | Type | Responsibility |
|---|---|---|
| `_IMG_TOOL_IDS` | Set | Top-level image tool identifiers. |
| `_IMG_PREFIXES` | Set | Prefixes used to recognize future sub-tool IDs. |
| `_ACCEPTED_EXTS` | Set | Allowed file extensions. |
| `_FORMAT_LABELS` | Map | Extension to human-readable format label. |
| `_currentObjectUrl` | String or null | Current blob URL for cleanup. |

Time complexity:

- `isImageTool`: O(1) set lookup plus O(k) string split where `k` is the number of segments in the tool ID.
- `_ext`: O(n) scan of the filename.
- Size formatting and escaping: O(n) relative to the length of the value.

Space complexity is constant because only one object URL is retained at a time.

**Section sources**
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)

### Thumbnail Rendering and CSS Layout
The preview card consists of:

- A centered wrapper with a fade-in animation.
- A thumbnail frame sized at 90×90 pixels.
- An `<img>` element using `object-fit: cover` and `object-position: center`.
- A circular remove button positioned at the top-right corner.
- Filename text truncated with ellipsis.
- A metadata row showing formatted size and format label.

CSS custom properties allow the card to inherit the active tool’s accent color through `--img-prev-color`.

Responsive behavior:

- The card is absolutely centered within the drop zone.
- The image fills the frame regardless of orientation.
- The remove button scales on hover.
- Text truncation keeps long filenames readable.

There is no built-in zoom, pan, or full-screen viewer in this component; those responsibilities belong to other tools if needed.

**Section sources**
- [image_preview.css:1-140](file://frontend/tools/images/image_preview.css#L1-L140)

### Dropzone Routing and Handler Resolution
The dropzone acts as the central dispatcher. For images, its relevant responsibilities are:

1. Importing the shared preview module.
2. Intercepting the image compressor queue before generic image handling.
3. Delegating to per-format converters for JPG, PNG, WEBP, SVG, and related tools.
4. Recognizing which tools should append files versus replace the existing selection.
5. Cleaning up previews and panels when users remove or clear files.

This design avoids duplicating drag-and-drop boilerplate while letting each tool define its own UI and backend workflow.

**Section sources**
- [dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [dropzone.js:200-500](file://frontend/scripts/dropzone.js#L200-L500)

### Multi-File JPG Converter Queue
The JPG converter implements a reusable multi-file pattern:

- Maintains a queue of `{ file, thumbnail }` entries.
- Renders a horizontal strip of thumbnail cards.
- Adds an “Add JPG” button to extend the queue.
- Supports drag-to-reorder when building a single PDF from multiple images.
- Uses `createImageBitmap` with low-quality resizing when available, falling back to `FileReader`.
- Sends single files directly and archives for multiple files.

Complexity considerations:

- Thumbnail generation is asynchronous and may block briefly on large images.
- The strip rebuilds on every queue change.
- Memory usage grows with the number of queued files until thumbnails are cleared during teardown.

**Section sources**
- [jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)

### Image Compressor Queue and Binary Format Detection
The image compressor adds richer analysis:

- Accepts many image formats, including SVG, AVIF, HEIC/HEIF, ICO, and BMP.
- Limits rendered cards to avoid heavy DOM construction.
- Batches rendering to improve responsiveness.
- Detects binary signatures for JPG, PNG, WEBP, AVIF/HEIC, GIF, BMP, TIFF, and ICO.
- Revokes all queued thumbnails during teardown.

Binary detection reads the first bytes of the file and maps magic numbers to format labels. This is useful for compression routing even when the MIME type or extension is unreliable.

**Section sources**
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)

### Images Category Navigation
The Images category script:

- Syncs card selection highlights with the active tool.
- Defines conversion sub-cards for PNG, WEBP, and JPG families.
- Integrates with the module-lock system to guide locked features.
- Works alongside the dropzone to wire tool-specific handlers.

**Section sources**
- [images.js:1-200](file://frontend/scripts/images.js#L1-L200)

## Dependency Analysis

```mermaid
graph LR
  Index["index.html"] --> Dropzone["dropzone.js"]
  Index --> Styles["image_preview.css"]
  Dropzone --> Preview["image_preview.js"]
  Dropzone --> Jpg["jpg_convertor.js"]
  Dropzone --> Compressor["image_compressor.js"]
  Dropzone --> Converters["Per-format convertors"]
  Preview --> Toolstate["toolstate.js"]
  Preview --> Notification["notificationStore.js"]
  Preview --> Progress["progress.js"]
  Mobile["mobile_upload.js"] --> Theme["Embedded theme data"]
```

**Diagram sources**
- [index.html:1-200](file://frontend/index.html#L1-L200)
- [dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)
- [jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

Key relationships:

- `index.html` loads the stylesheet for image previews and other tool styles.
- `dropzone.js` depends on `image_preview.js` for generic image tools and on per-format converters for specialized workflows.
- `image_preview.js` depends on tool state, notifications, and shared progress utilities.
- `mobile_upload.js` operates independently but mirrors similar image acceptance rules.

**Section sources**
- [index.html:1-200](file://frontend/index.html#L1-L200)
- [dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)

## Performance Considerations

### Lazy Loading for Large Images
The shared preview does not lazy-load beyond the browser’s default `<img>` loading behavior. It creates a blob URL immediately and lets the browser decode and render the image.

Recommendations:

- Use the shared preview only for quick confirmation.
- Defer heavy operations until the user confirms the conversion.
- Avoid creating multiple simultaneous blob URLs for the same file.
- Revoke blob URLs promptly when removing previews.

### Thumbnail Generation
Thumbnail generation differs by tool:

- Shared preview: uses a small fixed-size frame with `object-fit: cover`.
- JPG queue: uses `createImageBitmap` with resizing when available.
- Compressor queue: generates thumbnails conditionally and skips SVG previews.

Optimization tips:

- Limit the number of simultaneously decoded images.
- Batch DOM updates.
- Reuse thumbnails where possible.
- Avoid reading entire files into memory unless required.

### Memory Management
Blob URLs and decoded image data can retain memory until explicitly released.

Best practices:

- Call the preview removal function when clearing a file.
- Ensure teardown functions revoke queued thumbnails.
- Avoid keeping references to `File`, `ArrayBuffer`, or canvas data longer than necessary.
- Test with large collections to confirm no growing memory retention.

### Responsive Display
The preview card centers itself in the drop zone and fits the thumbnail frame regardless of image aspect ratio. For very large images:

- Prefer small thumbnails for browsing.
- Provide a separate full-viewer component if zoom or panning is required.
- Avoid forcing the full-resolution image into a small container without lazy loading.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Invalid Image Format Warning
If a dropped file has an unsupported extension, the shared preview rejects it and shows a warning.

Common causes:

- Wrong file extension.
- Renamed non-image file.
- Unsupported format outside the shared preview whitelist.

Resolution:

- Rename the file with a supported extension.
- Use a tool whose handler accepts the actual format.
- Check the mobile accept attribute if using phone transfer.

**Section sources**
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

### Preview Not Removing or Stale Image Showing
If the preview persists after clicking remove, verify:

- The remove button listener calls `removeImagePreview`.
- The drop zone still has the expected ID.
- No other panel or queue is holding references to the old DOM.

For queue-based tools, ensure the tool’s teardown function runs and clears its own strip.

**Section sources**
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)
- [jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)

### Blob URL Memory Leaks
Symptoms include increasing memory usage after repeatedly selecting and removing images.

Likely causes:

- Missing `URL.revokeObjectURL` call.
- Keeping references to queued thumbnails.
- Leaving panel DOM elements attached after navigation.

Fixes:

- Always use the provided remove functions.
- Revoke thumbnails in teardown routines.
- Avoid storing blob URLs in long-lived global objects.

**Section sources**
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)

### Slow Loading of Large Image Collections
Causes:

- Too many thumbnails decoded at once.
- Large source images decoded before compression or conversion.
- Rebuilding the entire thumbnail strip on every change.

Mitigations:

- Render batches incrementally.
- Limit visible cards.
- Use lower-quality thumbnails for queues.
- Defer expensive work until the user starts the operation.

**Section sources**
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)
- [jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)

### Mobile Camera Option Missing
The camera button is hidden when the active tool does not support image uploads.

Check:

- The embedded theme allows camera access.
- The tool ID matches an image-support rule.
- The allowed extensions include image types.
- The accept attribute includes image MIME types.

**Section sources**
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

## Accessibility and Browser Compatibility

### Accessibility Features
- The preview image includes an `alt` attribute derived from the filename.
- The remove button has an `aria-label`.
- The thumbnail frame is visually distinct and keyboard-accessible through focusable controls elsewhere in the application.
- Cards and controls follow the shared design system’s focus and hover states.

Improvements worth considering:

- Add `role="img"` or descriptive `aria-describedby` for metadata when screen readers need more context.
- Provide a keyboard shortcut to remove the preview.
- Ensure focus moves predictably after removing or replacing a file.

**Section sources**
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)
- [cards.css:1-242](file://frontend/styles/cards.css#L1-L242)

### Browser Compatibility Notes
- Blob URLs require modern browsers; they are widely supported in desktop and mobile browsers.
- `createImageBitmap` is used for efficient thumbnail generation but may fall back to `FileReader`.
- CSS custom properties are used for theming and are broadly supported in modern environments.
- `color-mix` is used in some CSS for subtle effects; older browsers may degrade gracefully to base colors.

[No sources needed since this section provides general guidance]

## Conclusion
ToolCEO’s image preview utilities combine a lightweight shared preview for quick validation with robust per-tool queues for multi-file workflows. The architecture separates concerns clearly:

- `dropzone.js` handles global file events and routing.
- `image_preview.js` manages shared image validation, preview creation, and cleanup.
- Per-format converters manage tool-specific queues, metadata, and backend interactions.
- `mobile_upload.js` mirrors image support decisions for phone transfers.

For best results:

- Use the shared preview for immediate feedback.
- Rely on queue-based tools for batch operations.
- Revoke blob URLs and tear down panels consistently.
- Keep thumbnails small and defer heavy decoding.
- Validate both extensions and binary signatures when format accuracy matters.