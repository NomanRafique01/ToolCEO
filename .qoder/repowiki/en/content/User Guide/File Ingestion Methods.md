# File Ingestion Methods

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [dropzone.js](file://frontend/scripts/dropzone.js)
- [mobileTransferModal.js](file://frontend/scripts/mobileTransferModal.js)
- [mobileSession.js](file://frontend/scripts/mobileSession.js)
- [mobile_upload.js](file://frontend/mobile/mobile_upload.js)
- [mobile_upload.py](file://backend/routers/mobile_upload.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [mobile_transfer.css](file://frontend/styles/mobile_transfer.css)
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
This document explains every file ingestion method available in ToolCEO. It covers:
- The drag-and-drop interface, supported formats, visual feedback, and error handling.
- The traditional file picker dialog and batch selection behavior.
- The mobile transfer feature: QR pairing, wireless upload from phones, connection state management, and troubleshooting.
- Validation rules, size limits, progress indicators, and best practices for large files or batches.

ToolCEO is designed as a local-first conversion application with no required internet access for conversions and no built-in file-size limits. Mobile pairing uses the local network only.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
File ingestion spans three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend desktop UI | Drag-and-drop zone, click-to-browse, tool routing, SSE progress, phone pairing panel | `frontend/scripts/dropzone.js`, `frontend/scripts/mobileTransferModal.js`, `frontend/styles/mobile_transfer.css` |
| Frontend mobile page | Phone browser page that scans the QR link, picks files, uploads them, mirrors desktop job progress | `frontend/mobile/mobile_upload.js`, `frontend/mobile/mobile_upload.css` |
| Backend service | Session store, format metadata, LAN IP discovery, session lifecycle, status polling, upload endpoints, SSE progress and download | `backend/routers/mobile_upload.py`, `backend/routers/sse_progress.py` |

```mermaid
graph TB
  subgraph "Desktop Frontend"
    DZ["dropzone.js<br/>Drag-and-drop + tool routing"]
    MTP["mobileTransferModal.js<br/>QR pairing panel"]
  end

  subgraph "Mobile Browser Page"
    MP["mobile_upload.js<br/>Phone upload + job mirror"]
  end

  subgraph "Backend Service"
    MU["mobile_upload.py<br/>Sessions, format meta, status"]
    SSE["sse_progress.py<br/>Progress stream + download"]
  end

  DZ --> MU
  MTP --> MU
  MP --> MU
  DZ --> SSE
  MP --> SSE
```

**Diagram sources**
- [dropzone.js:201-330](file://frontend/scripts/dropzone.js#L201-L330)
- [mobileTransferModal.js:201-380](file://frontend/scripts/mobileTransferModal.js#L201-L380)
- [mobile_upload.js:201-420](file://frontend/mobile/mobile_upload.js#L201-L420)
- [mobile_upload.py:400-555](file://backend/routers/mobile_upload.py#L400-L555)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [README.md:120-220](file://README.md#L120-L220)

## Core Components

### Drag-and-Drop Interface
The drop zone is the primary ingestion point on the desktop. It supports:
- Clicking to browse files through the native file picker.
- Dragging files over the workspace area.
- Dropping files into the active tool.
- Multi-file drops for tools that support batch queues.
- Visual morphing between the hero card and the selected tool’s input panel.

Supported inputs are not hard-coded to a single list; instead, each tool declares whether it accepts multiple files and how those files should be appended or replaced. For example, merge and image-to-PDF workflows append additional files, while single-input converters replace the current selection.

Visual feedback includes:
- A default icon and helper text before any file is loaded.
- Tool-specific icons, tags, and hints once a tool is active.
- State classes such as processing, scanning, done, and error that hide generic action buttons when necessary.
- A “no tool selected” warning notification.
- Invalid PDF warnings where applicable.

Error handling includes:
- Notifications when no tool is selected.
- Format validation per tool.
- Suppression of restore notices during restoration.
- Guarding against accidental file removal clicks.

Batch behavior:
- Tools declare multi-file support via an endpoint map and explicit checks.
- Selected files can be remembered across tool navigation using persistent state helpers.
- Clear controls exist for queue-level actions.

Best practices:
- Always select a tool before dropping files.
- Use batch-capable tools for multiple images, archives, or PDFs.
- Remove unwanted files from a queue before starting a conversion.

**Section sources**
- [dropzone.js:1-120](file://frontend/scripts/dropzone.js#L1-L120)
- [dropzone.js:201-330](file://frontend/scripts/dropzone.js#L201-L330)
- [dropzone.js:330-532](file://frontend/scripts/dropzone.js#L330-L532)
- [mobile_transfer.css:1-120](file://frontend/styles/mobile_transfer.css#L1-L120)

### Traditional File Picker Dialog
When the user clicks the drop zone without dragging a file, the desktop opens the operating system’s file picker. The implementation delegates actual file picking to tool-specific handlers. The drop zone centralizes:
- Endpoints mapping tool identifiers to backend URLs.
- Whether a tool accepts multiple files.
- Warnings for missing tool selection or invalid formats.

Supported formats are therefore defined by the active tool rather than a single global allowlist. Common categories include:
- PDF tools and PDF conversions.
- Office documents such as DOCX, XLSX, PPTX, ODT, CSV, and TXT.
- Images including JPG, PNG, WebP, SVG, GIF, BMP, TIFF, HEIC, and AVIF.
- eBooks such as EPUB, MOBI, AZW3, FB2, and RTF.
- Archives such as ZIP, RAR, 7Z, TAR, and compressed variants.

For batch operations, the file picker allows selecting multiple files when the active tool supports it. The UI then renders thumbnails, queues, or preview panels depending on the tool family.

Validation and errors:
- If no tool is active, a warning is shown.
- Some tools validate content beyond extension, such as PDF structure.
- Unsupported formats produce notifications rather than silent failures.

Best practices:
- Select the intended tool first so the correct accept filter and handler apply.
- Use the clear or remove controls to trim large queues before converting.
- Prefer dedicated batch tools for merging, compressing, or converting many files.

**Section sources**
- [dropzone.js:201-330](file://frontend/scripts/dropzone.js#L201-L330)
- [README.md:140-220](file://README.md#L140-L220)

### Mobile Transfer Feature
The mobile transfer feature lets users send files wirelessly from a phone to the currently active desktop tool. It works over the local Wi-Fi network and does not require cloud services.

Key stages:
1. Open the Send from Phone panel inside the drop zone.
2. Generate a pairing session and display a QR code.
3. Scan the QR code with the phone camera.
4. On the phone, choose gallery files or take a photo when the active tool supports images.
5. Upload selected files to the desktop backend.
6. Execute the desktop tool with the uploaded files.
7. Mirror progress and results back to both desktop and phone.

Supported mobile input types depend on the active tool:
- Image tools can enable camera capture.
- Document, PDF, eBook, and archive tools use gallery browsing only.
- Accept filters and allowed extensions are derived from the active tool’s metadata.

Connection states visible on the phone include:
- Connected.
- Sending.
- Reconnecting.
- Offline.
- Disconnected.
- Session expired.

Progress indicators:
- Desktop uses Server-Sent Events to stream progress from 0% to completion or error.
- The mobile page polls the session status and mirrors the same ring-based progress view.
- Completed jobs expose a download button on the phone and a download card on the desktop.

Best practices:
- Keep the desktop and phone on the same Wi-Fi network.
- Leave the mobile upload tab open while uploading and processing.
- Avoid switching the active desktop tool while a phone session is live unless you intentionally disconnect.

**Section sources**
- [mobileTransferModal.js:1-120](file://frontend/scripts/mobileTransferModal.js#L1-L120)
- [mobileTransferModal.js:201-380](file://frontend/scripts/mobileTransferModal.js#L201-L380)
- [mobile_upload.js:201-420](file://frontend/mobile/mobile_upload.js#L201-L420)
- [mobile_upload.py:400-555](file://backend/routers/mobile_upload.py#L400-L555)

## Architecture Overview

```mermaid
sequenceDiagram
  participant User as "User"
  participant Desktop as "Drop Zone<br/>dropzone.js"
  participant Panel as "Phone Pairing Panel<br/>mobileTransferModal.js"
  participant Backend as "Mobile Router<br/>mobile_upload.py"
  participant Phone as "Mobile Page<br/>mobile_upload.js"
  participant Progress as "SSE Progress<br/>sse_progress.py"

  User->>Desktop: "Open Send from Phone"
  Desktop->>Panel: "Render pairing panel"
  Panel->>Backend: "Create pairing session"
  Backend-->>Panel: "Session ID, URL, theme, format metadata"
  Panel->>Panel: "Generate QR code"
  Panel-->>User: "Show QR code and instructions"
  User->>Phone: "Scan QR and open upload page"
  Phone->>Backend: "Ping session and poll status"
  Phone->>Backend: "Upload selected files"
  Backend->>Desktop: "Mirror pending files and execution request"
  Desktop->>Backend: "Start background job"
  Backend->>Progress: "Register job"
  Progress-->>Desktop: "Stream progress events"
  Backend-->>Phone: "Mirror job status and progress"
  Progress-->>Phone: "Download result when complete"
```

**Diagram sources**
- [mobileTransferModal.js:201-380](file://frontend/scripts/mobileTransferModal.js#L201-L380)
- [mobile_upload.py:400-555](file://backend/routers/mobile_upload.py#L400-L555)
- [mobile_upload.js:201-420](file://frontend/mobile/mobile_upload.js#L201-L420)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Detailed Component Analysis

### Drag-and-Drop Processing Flow
The drop zone resolves the active tool, maps it to a backend endpoint, determines multi-file behavior, and routes files to the appropriate tool handler. It also manages:
- Hero-card and drop-zone morphing.
- Persistent file state across tool switches.
- Restore notices when returning to a tool.
- Removal guards for control clicks.
- Integration with mobile pairing, which can block normal desktop upload while paired.

```mermaid
flowchart TD
  Start(["File Input"]) --> HasTool{"Active tool selected?"}
  HasTool -->|No| ShowWarning["Show 'Select a tool' warning"]
  HasTool -->|Yes| Route["Map tool to backend endpoint"]
  Route --> Multi{"Tool accepts multiple files?"}
  Multi -->|Yes| AppendOrReplace["Append or replace according to tool mode"]
  Multi -->|No| Replace["Replace current selection"]
  AppendOrReplace --> Validate["Validate format per tool"]
  Replace --> Validate
  Validate --> Valid{"Valid format?"}
  Valid -->|No| ShowFormatError["Show format error notification"]
  Valid -->|Yes| Render["Render tool input, thumbnails, or queue"]
  Render --> Done(["Ready to execute"])
```

**Diagram sources**
- [dropzone.js:201-532](file://frontend/scripts/dropzone.js#L201-L532)

**Section sources**
- [dropzone.js:201-532](file://frontend/scripts/dropzone.js#L201-L532)

### Mobile Pairing and Wireless Upload Flow
The pairing flow is implemented directly inside the drop zone rather than as a separate overlay. The desktop creates a session, generates a QR code, binds the session to job mirroring, and starts polling for phone connectivity. The mobile page discovers its session, applies the desktop-provided theme and format metadata, and manages upload, heartbeat, and job mirroring.

```mermaid
sequenceDiagram
  participant Panel as "Pairing Panel"
  participant Backend as "Session Store"
  participant Phone as "Mobile Page"
  participant Job as "Job Registry"

  Panel->>Backend: "POST create session with tool metadata"
  Backend-->>Panel: "Return session_id, URL, theme, allowed_exts"
  Panel->>Panel: "Generate QR code from URL"
  Phone->>Backend: "GET/POST session status and ping"
  Phone->>Backend: "POST upload files"
  Backend->>Job: "Trigger desktop tool execution"
  Job-->>Phone: "Mirror job status and progress"
  Phone->>Backend: "GET download when job completes"
```

**Diagram sources**
- [mobileTransferModal.js:201-380](file://frontend/scripts/mobileTransferModal.js#L201-L380)
- [mobile_upload.py:400-555](file://backend/routers/mobile_upload.py#L400-L555)
- [mobile_upload.js:201-420](file://frontend/mobile/mobile_upload.js#L201-L420)

**Section sources**
- [mobileTransferModal.js:1-120](file://frontend/scripts/mobileTransferModal.js#L1-L120)
- [mobileTransferModal.js:201-380](file://frontend/scripts/mobileTransferModal.js#L201-L380)
- [mobile_upload.js:201-420](file://frontend/mobile/mobile_upload.js#L201-L420)
- [mobile_upload.py:400-555](file://backend/routers/mobile_upload.py#L400-L555)

### File Validation Rules
Validation is primarily per-tool:

| Category | Typical Accepted Formats | Camera Capture |
|---|---|---:|
| Images | JPG, JPEG, PNG, WebP, BMP, GIF, TIFF, HEIC, HEIF, AVIF, SVG | Yes for most image input tools |
| PDF tools and PDF conversions | PDF; encrypted tool may accept `.tceo` | No |
| Office documents | DOCX, XLSX, PPTX, ODT, CSV, TXT | No |
| eBooks | EPUB, MOBI, AZW3, FB2, RTF | No |
| Archives | ZIP, RAR, 7Z, TAR, TAR.GZ, and related archive formats | No |
| Arbitrary archive creation/merging | Any files | No |

The mobile upload page derives accepted formats from backend-provided metadata. If a tool does not explicitly support images, the camera option is hidden even if the device has a camera.

Validation errors surface as notifications on the desktop and as disconnected or expired session screens on the phone when the session becomes unavailable.

**Section sources**
- [mobileTransferModal.js:380-601](file://frontend/scripts/mobileTransferModal.js#L380-L601)
- [mobile_upload.py:1-200](file://backend/routers/mobile_upload.py#L1-L200)
- [mobile_upload.py:201-555](file://backend/routers/mobile_upload.py#L201-L555)
- [mobile_upload.js:201-320](file://frontend/mobile/mobile_upload.js#L201-L320)

### Size Limits and Progress Indicators
Size limits:
- ToolCEO advertises no file-size limits because processing is local.
- Practical limits come from disk space, memory, and backend upload storage.
- Mobile sessions store temporary files under a temporary directory and expire after a configurable TTL.

Progress indicators:
- Desktop SSE endpoint streams job state, percentage, filename, media type, optional compression stats, and cancellation status.
- The mobile page polls session status and shows a circular progress ring synchronized with the desktop job.
- Completion triggers a download response that waits briefly for the job to finalize before serving bytes.

```mermaid
flowchart TD
  UploadStart["Files uploaded from phone"] --> BackendStore["Backend stores files in session directory"]
  BackendStore --> Execute["Desktop tool execution begins"]
  Execute --> ProgressStream["SSE progress events"]
  ProgressStream --> DesktopUI["Desktop updates progress bar"]
  ProgressStream --> PhoneUI["Phone updates progress ring"]
  Execute --> Done{"Job completed?"}
  Done -->|Yes| Download["Serve final file"]
  Download --> DesktopUI
  Download --> PhoneUI
  Done -->|No| ProgressStream
```

**Diagram sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [mobile_upload.js:420-602](file://frontend/mobile/mobile_upload.js#L420-L602)
- [mobile_upload.py:400-555](file://backend/routers/mobile_upload.py#L400-L555)

**Section sources**
- [README.md:140-220](file://README.md#L140-L220)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [mobile_upload.js:420-602](file://frontend/mobile/mobile_upload.js#L420-L602)

### Error Handling and Edge Cases
Common error scenarios:
- No tool selected: desktop shows a warning before accepting files.
- Unsupported format: tool-specific validation rejects the file.
- Backend unavailable during pairing: the pairing panel retries requests and surfaces an error.
- QR generation failure: status text indicates the QR code could not load.
- Network loss on phone: the page shows offline or reconnecting states and attempts to resume.
- Session expired or not found: phone displays an expired/disconnected screen.
- Job not ready for download: the download endpoint returns a not-ready error until completion.

Recovery actions:
- Retry pairing or copy the link manually.
- Allow firewall access when prompted by Windows.
- Refresh the mobile upload page or scan a new QR code.
- Disconnect the phone session before loading another desktop tool.

**Section sources**
- [dropzone.js:201-330](file://frontend/scripts/dropzone.js#L201-L330)
- [mobileTransferModal.js:1-120](file://frontend/scripts/mobileTransferModal.js#L1-L120)
- [mobileTransferModal.js:201-380](file://frontend/scripts/mobileTransferModal.js#L201-L380)
- [mobile_upload.js:201-420](file://frontend/mobile/mobile_upload.js#L201-L420)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Dependency Analysis

```mermaid
graph LR
  Dropzone["dropzone.js"] --> ToolState["toolstate.js"]
  Dropzone --> FileState["fileState.js"]
  Dropzone --> Notification["notificationStore.js"]
  Dropzone --> ProgressShared["tools/shared/progress.js"]
  Dropzone --> Splitter["documents/pdf_tools/splitter/splitter.js"]
  Dropzone --> Merger["documents/pdf_tools/merger/merger.js"]
  Dropzone --> Compressor["documents/pdf_tools/compressor/compressor.js"]
  Dropzone --> Encrypt["documents/pdf_tools/encrypt/encrypt.js"]
  Dropzone --> Rotate["documents/pdf_tools/rotate/rotate.js"]
  Dropzone --> Editor["documents/pdf_tools/editor/editor.js"]
  Dropzone --> Watermark["documents/pdf_tools/water_mark/water_mark.js"]
  Dropzone --> Extractor["documents/pdf_tools/extractor/extractor.js"]
  Dropzone --> MobileMirror["mobileJobMirror.js"]
  MobileTransfer["mobileTransferModal.js"] --> Dropzone
  MobileTransfer --> MobileMirror
  MobileSession["mobileSession.js"] --> MobileMirror
  MobilePage["mobile_upload.js"] --> MobileRouter["mobile_upload.py"]
  Desktop["dropzone.js"] --> MobileRouter
  Desktop --> SSE["sse_progress.py"]
  MobilePage --> SSE
```

**Diagram sources**
- [dropzone.js:1-120](file://frontend/scripts/dropzone.js#L1-L120)
- [mobileTransferModal.js:1-120](file://frontend/scripts/mobileTransferModal.js#L1-L120)
- [mobileSession.js:1-6](file://frontend/scripts/mobileSession.js#L1-L6)
- [mobile_upload.js:201-420](file://frontend/mobile/mobile_upload.js#L201-L420)
- [mobile_upload.py:400-555](file://backend/routers/mobile_upload.py#L400-L555)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [dropzone.js:1-120](file://frontend/scripts/dropzone.js#L1-L120)
- [mobileTransferModal.js:1-120](file://frontend/scripts/mobileTransferModal.js#L1-L120)
- [mobileSession.js:1-6](file://frontend/scripts/mobileSession.js#L1-L6)

## Performance Considerations
- Large batches: prefer tools designed for queues, such as merge, image-to-PDF, archive creation, and compressor tools.
- Memory pressure: avoid opening extremely large files in preview-heavy tools unless needed.
- Background processing: keep the app window active while jobs run; progress is streamed through SSE.
- Mobile uploads: keep the phone upload tab visible; heartbeats and status polling stop while the page is hidden.
- Temporary storage: mobile uploads use a temporary directory with session expiration; clean up old transfers by closing the pairing panel or waiting for TTL cleanup.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Desktop Drag-and-Drop Fails
- Ensure a tool is selected before dropping files.
- Check the active tool’s supported formats.
- Look for warning notifications about unsupported formats.
- If the mobile transfer panel is active, it may suppress normal desktop upload until disconnected.

**Section sources**
- [dropzone.js:201-330](file://frontend/scripts/dropzone.js#L201-L330)

### File Picker Does Not Open or Accepts Wrong Files
- Verify the active tool matches the intended conversion.
- Confirm the OS file picker reflects the tool’s accept attributes.
- For batch operations, confirm the tool supports multiple files.

**Section sources**
- [dropzone.js:201-330](file://frontend/scripts/dropzone.js#L201-L330)

### QR Code Does Not Load
- Wait for backend initialization; pairing retries several times.
- Check for QR generation errors in the pairing status text.
- Try copying the link manually if QR rendering fails.

**Section sources**
- [mobileTransferModal.js:201-380](file://frontend/scripts/mobileTransferModal.js#L201-L380)

### Phone Cannot Open the QR Link
- Confirm desktop and phone are on the same Wi-Fi network.
- Allow Windows Firewall access when prompted.
- Use the copied link if automatic discovery fails.
- Verify the backend port is reachable from the phone.

**Section sources**
- [mobileTransferModal.js:201-380](file://frontend/scripts/mobileTransferModal.js#L201-L380)
- [mobile_upload.py:400-555](file://backend/routers/mobile_upload.py#L400-L555)

### Connection Drops During Upload
- The mobile page distinguishes offline, disconnected, and expired states.
- Reconnect automatically when the network returns.
- If the session expires, scan a new QR code.
- Do not close the pairing panel while the phone is still connected.

**Section sources**
- [mobile_upload.js:201-420](file://frontend/mobile/mobile_upload.js#L201-L420)

### Progress Stalls or Download Fails
- Check whether the background job finished successfully.
- Use the SSE progress endpoint conceptually to verify job state.
- Retry the download when the job is marked done.
- Cancel long-running jobs through the progress API if supported by the surrounding workflow.

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [mobile_upload.js:420-602](file://frontend/mobile/mobile_upload.js#L420-L602)

## Conclusion
ToolCEO provides three complementary ingestion paths:
- Drag-and-drop for fast desktop interaction.
- The traditional file picker for conventional browsing and batch selection.
- Mobile transfer for wireless uploads from phones directly into the active tool.

All methods converge on the same backend job engine and progress infrastructure. Validation is per-tool, size limits are effectively bounded only by local hardware, and progress is visible on both desktop and mobile. Following the best practices in this document helps ensure smooth handling of large files, batches, and unstable mobile connections.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Supported File Types Summary
- Images: JPG, JPEG, PNG, WebP, BMP, GIF, TIFF, HEIC, HEIF, AVIF, SVG.
- PDFs: PDF; encrypted tool may additionally accept `.tceo`.
- Office: DOCX, XLSX, PPTX, ODT, CSV, TXT.
- eBooks: EPUB, MOBI, AZW3, FB2, RTF.
- Archives: ZIP, RAR, 7Z, TAR, TAR.GZ, and related archive formats.
- Archive creation/merging: any files.

These values are derived from tool metadata in the frontend and backend routers rather than a single global list.

**Section sources**
- [mobileTransferModal.js:380-601](file://frontend/scripts/mobileTransferModal.js#L380-L601)
- [mobile_upload.py:1-200](file://backend/routers/mobile_upload.py#L1-L200)
- [mobile_upload.py:201-555](file://backend/routers/mobile_upload.py#L201-L555)