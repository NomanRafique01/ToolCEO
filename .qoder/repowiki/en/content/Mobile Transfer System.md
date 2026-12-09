# Mobile Transfer System

<cite>
**Referenced Files in This Document**
- [mobileSession.js](file://frontend/scripts/mobileSession.js)
- [mobileJobMirror.js](file://frontend/scripts/mobileJobMirror.js)
- [mobileTransferModal.js](file://frontend/scripts/mobileTransferModal.js)
- [mobile_upload.py](file://backend/routers/mobile_upload.py)
- [mobile_upload.js](file://frontend/mobile/mobile_upload.js)
- [mobile_upload.css](file://frontend/mobile/mobile_upload.css)
- [mobile_transfer.css](file://frontend/styles/mobile_transfer.css)
- [main_backend.py](file://backend/main_backend.py)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Security Considerations](#security-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction
ToolCEO’s mobile transfer feature enables wireless file transfer from a smartphone directly into the desktop application. The workflow is centered on QR code pairing: the desktop generates a temporary, tool-scoped session and displays a scannable link; the mobile browser opens that page and polls the backend for status. When files are selected or captured on the phone, they are uploaded to the desktop’s local backend, ingested into the active ToolCEO tool, and processed automatically. During processing, progress and completion states are mirrored back to the mobile interface so both screens stay synchronized.

This system combines:
- A FastAPI backend router that manages sessions, uploads, file retrieval, and job mirroring.
- A desktop Electron/HTML frontend panel that creates the QR pairing UI and consumes the same session state.
- A standalone mobile web page served by the backend that runs entirely in a mobile browser.
- A lightweight job mirror bridge that links desktop conversion jobs to the paired phone view.

## Project Structure
The mobile transfer feature spans backend routers, desktop frontend scripts, and a self-contained mobile web bundle:

```mermaid
graph TB
  subgraph "Desktop Frontend"
    MTM["mobileTransferModal.js"]
    MJM["mobileJobMirror.js"]
    CSS_DT["mobile_transfer.css"]
  end

  subgraph "Backend"
    MUPY["mobile_upload.py"]
    MAINBE["main_backend.py"]
  end

  subgraph "Mobile Web Page"
    MUJS["mobile_upload.js"]
    MUCCS["mobile_upload.css"]
  end

  MTM --> MUPY
  MJM --> MUPY
  MUJS --> MUPY
  MUPY --> MAINBE
  MUJS --> MUCCS
  MTM --> CSS_DT
```

**Diagram sources**
- [mobileTransferModal.js:201-360](file://frontend/scripts/mobileTransferModal.js#L201-L360)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobile_upload.py:554-720](file://backend/routers/mobile_upload.py#L554-L720)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)
- [mobile_upload.css:1-5](file://frontend/mobile/mobile_upload.css#L1-L5)
- [mobile_transfer.css:1-200](file://frontend/styles/mobile_transfer.css#L1-L200)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

**Section sources**
- [mobileTransferModal.js:1-200](file://frontend/scripts/mobileTransferModal.js#L1-L200)
- [mobile_upload.py:1-120](file://backend/routers/mobile_upload.py#L1-L120)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)
- [mobile_transfer.css:1-200](file://frontend/styles/mobile_transfer.css#L1-L200)

## Core Components
| Component | Responsibility | Key Implementation Notes |
|---|---|---|
| Desktop pairing panel | Creates sessions, renders QR code, shows connection badge, and ingests uploaded files | Uses `/api/mobile/session/create`, polls `/status`, and fetches files via `/api/mobile/session/{id}/file/{index}` |
| Session storage and API | Manages pairing lifecycle, file queues, execution requests, and job mirroring | In-memory `SESSIONS` dictionary with 15-minute TTL, heartbeat-based liveness, and per-session temp directories |
| Mobile upload page | Provides gallery/camera selection, file validation, background upload, and live job mirroring | Served by `/mobile-upload`, uses polling and adaptive timers |
| Job mirror bridge | Links desktop conversion jobs to the paired phone and mirrors clear/remove/reorder actions | Dependency-free module shared between the transfer modal and job state handlers |
| Backend host process | Starts the FastAPI server and fixes platform-specific SSE disconnect behavior | Defaults to port `8765`, binds `0.0.0.0` unless overridden |

**Section sources**
- [mobileTransferModal.js:201-500](file://frontend/scripts/mobileTransferModal.js#L201-L500)
- [mobile_upload.py:554-950](file://backend/routers/mobile_upload.py#L554-L950)
- [mobile_upload.js:200-600](file://frontend/mobile/mobile_upload.js#L200-L600)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

## Architecture Overview
The pairing and transfer flow follows a request-poll model rather than persistent WebSocket connections. This keeps mobile compatibility predictable while allowing real-time-like updates through short polling intervals.

```mermaid
sequenceDiagram
  participant User as "User"
  participant Desktop as "Desktop Frontend<br/>mobileTransferModal.js"
  participant Backend as "FastAPI Router<br/>mobile_upload.py"
  participant Phone as "Mobile Browser<br/>mobile_upload.js"
  participant Pipeline as "ToolCEO Processing Pipeline"

  User->>Desktop: Open Send from Phone
  Desktop->>Backend: POST /api/mobile/session/create
  Backend-->>Desktop: {session_id, url, theme}
  Desktop->>Desktop: Generate QR Code
  Desktop->>Phone: User scans URL
  Phone->>Backend: GET /mobile-upload
  Phone->>Backend: POST /api/mobile/session/{id}/ping
  Phone->>Backend: GET /api/mobile/session/{id}/status (poll)
  Phone->>Backend: POST /api/mobile/upload/{id}
  Backend-->>Phone: Upload response
  Desktop->>Backend: GET /api/mobile/session/{id}/status (poll)
  Desktop->>Desktop: Fetch files and call handleExternalFiles()
  Desktop->>Pipeline: Start conversion job
  Desktop->>Backend: POST /api/mobile/session/{id}/job
  Phone->>Backend: GET /api/mobile/session/{id}/status (faster poll)
  Backend-->>Phone: Mirrored job snapshot
  Phone->>Phone: Show progress ring or download card
```

**Diagram sources**
- [mobileTransferModal.js:201-360](file://frontend/scripts/mobileTransferModal.js#L201-L360)
- [mobileTransferModal.js:901-1284](file://frontend/scripts/mobileTransferModal.js#L901-L1284)
- [mobile_upload.py:554-720](file://backend/routers/mobile_upload.py#L554-L720)
- [mobile_upload.py:950-1100](file://backend/routers/mobile_upload.py#L950-L1100)
- [mobile_upload.js:200-600](file://frontend/mobile/mobile_upload.js#L200-L600)
- [mobile_upload.js:600-990](file://frontend/mobile/mobile_upload.js#L600-L990)

## Detailed Component Analysis

### QR Code Pairing Workflow
The desktop pairing panel lives inside the normal drop zone. It does not open a separate overlay window. When a tool is active, the user taps “Send from Phone,” which:
1. Validates that a tool is selected and the desktop is online.
2. Sends a create-session request containing tool identity, colors, icons, allowed extensions, accept attributes, format labels, and camera support flags.
3. Stores the returned session ID and generated URL.
4. Generates a QR code using the desktop shell if available, otherwise falls back to a fallback path.
5. Begins polling the session status endpoint.
6. On successful pairing, hides the panel but keeps the session alive and shows a “Connected with Phone” badge.

```mermaid
flowchart TD
  Start["Open Send from Phone"] --> ValidateTool["Validate Active Tool"]
  ValidateTool --> CreateSession["POST /api/mobile/session/create"]
  CreateSession --> QRGenerate["Generate QR Code"]
  QRGenerate --> PollStatus["Start Status Polling"]
  PollStatus --> Connected{"Phone Scans Link?"}
  Connected -->|Yes| RevealBadge["Reveal Dropzone + Connected Badge"]
  Connected -->|No| Waiting["Waiting for Phone"]
```

**Diagram sources**
- [mobileTransferModal.js:201-360](file://frontend/scripts/mobileTransferModal.js#L201-L360)
- [mobileTransferModal.js:501-900](file://frontend/scripts/mobileTransferModal.js#L501-L900)
- [mobile_upload.py:720-820](file://backend/routers/mobile_upload.py#L720-L820)

**Section sources**
- [mobileTransferModal.js:1-200](file://frontend/scripts/mobileTransferModal.js#L1-L200)
- [mobileTransferModal.js:201-360](file://frontend/scripts/mobileTransferModal.js#L201-L360)
- [mobileTransferModal.js:501-900](file://frontend/scripts/mobileTransferModal.js#L501-L900)
- [mobile_upload.py:720-820](file://backend/routers/mobile_upload.py#L720-L820)

### Mobile Web Interface
The mobile page is an HTML/CSS/JavaScript page served by the backend at `/mobile-upload`. It includes:
- A branded header with the ToolCEO logo and a live connection badge.
- A drop zone that supports gallery browsing, optional camera capture, drag-and-drop where supported, and thumbnail previews.
- Format validation against the session’s allowed extensions and accept attribute.
- Background upload using `XMLHttpRequest` with progress events forwarded to the backend.
- Adaptive polling that switches between idle and processing intervals.
- Job-mirror views showing a circular progress ring and a download card after completion.

Key behaviors:
- Camera capture is enabled only when the backend marks the tool as image-capable.
- Invalid formats trigger a shake animation, haptic feedback, and a toast explaining the required format.
- Single-file tools reject extra selections even if the picker returns multiple files.
- Disconnection states are shown with localized titles and instructions to scan a new QR code.

```mermaid
flowchart TD
  LoadPage["GET /mobile-upload?session={id}&tool={tool}"] --> ApplyTheme["Apply Theme + Allowed Formats"]
  ApplyTheme --> SelectFiles["Gallery / Camera / Drag Drop"]
  SelectFiles --> ValidateFormat["Validate Against Allowed Extensions"]
  ValidateFormat -->|Invalid| Toast["Show Invalid Format Toast"]
  ValidateFormat -->|Valid| QueueItems["Build Thumbnail Strip"]
  QueueItems --> Upload["POST /api/mobile/upload/{session}"]
  Upload --> Progress["Forward Upload Progress"]
  Progress --> ServerComplete["Server Saves Files"]
  ServerComplete --> DesktopIngest["Desktop Polls Status + Ingests Files"]
  DesktopIngest --> JobMirror["Desktop Starts Job + Mirrors Job State"]
  JobMirror --> PhoneView["Phone Shows Progress or Download Card"]
```

**Diagram sources**
- [mobile_upload.py:1100-1340](file://backend/routers/mobile_upload.py#L1100-L1340)
- [mobile_upload.js:200-600](file://frontend/mobile/mobile_upload.js#L200-L600)
- [mobile_upload.js:600-990](file://frontend/mobile/mobile_upload.js#L600-L990)
- [mobile_upload.js:990-1406](file://frontend/mobile/mobile_upload.js#L990-L1406)

**Section sources**
- [mobile_upload.py:1100-1340](file://backend/routers/mobile_upload.py#L1100-L1340)
- [mobile_upload.js:200-600](file://frontend/mobile/mobile_upload.js#L200-L600)
- [mobile_upload.js:600-990](file://frontend/mobile/mobile_upload.js#L600-L990)
- [mobile_upload.js:990-1406](file://frontend/mobile/mobile_upload.js#L990-L1406)

### File Selection, Transfer Status, and Automatic Processing
On the mobile side:
- Gallery and camera inputs populate a local queue of file items.
- Each item can have a generated thumbnail for images.
- Users can remove individual files before sending.
- Sending constructs a multipart form with all selected files and tracks byte-level upload progress.
- After upload completes, the mobile UI marks items as sent and shows a success toast.

On the desktop side:
- The pairing panel polls `/api/mobile/session/{id}/status`.
- When the backend reports completed unacknowledged files, the desktop fetches each file by index and passes them to `handleExternalFiles`.
- The active ToolCEO tool receives the files and begins its normal ingestion pipeline.
- For reorder operations, the desktop clears the current queue and reloads files in the new order.

```mermaid
sequenceDiagram
  participant Phone as "Mobile Upload Page"
  participant Backend as "Upload Router"
  participant Desktop as "Pairing Panel"
  participant Tool as "Active Tool"

  Phone->>Backend: POST /api/mobile/upload/{session}
  Backend-->>Phone: Success with saved file metadata
  Desktop->>Backend: GET /api/mobile/session/{id}/status
  Backend-->>Desktop: Completed batch with pending files
  Desktop->>Backend: GET /api/mobile/session/{id}/file/{index}
  Desktop->>Tool: handleExternalFiles(file objects)
  Tool-->>Desktop: Processing starts
```

**Diagram sources**
- [mobile_upload.js:990-1406](file://frontend/mobile/mobile_upload.js#L990-L1406)
- [mobileTransferModal.js:901-1284](file://frontend/scripts/mobileTransferModal.js#L901-L1284)
- [mobile_upload.py:950-1100](file://backend/routers/mobile_upload.py#L950-L1100)

**Section sources**
- [mobile_upload.js:990-1406](file://frontend/mobile/mobile_upload.js#L990-L1406)
- [mobileTransferModal.js:901-1284](file://frontend/scripts/mobileTransferModal.js#L901-L1284)
- [mobile_upload.py:950-1100](file://backend/routers/mobile_upload.py#L950-L1100)

### Session Management System
Sessions are stored in memory and include:
- Tool identity and branding tokens.
- Allowed extensions, accept attributes, format label, and camera permission.
- Connection state: `waiting`, `connected`, `uploading`, `completed`, `cancelled`, `phone_disconnected`.
- File queue with acked indices.
- Pending execution, clear, reorder, and remove signals.
- Transfer progress counters and batch identifiers.
- Mirrored job state.

Lifecycle highlights:
- Sessions expire after 15 minutes.
- Heartbeats update `last_seen`; pages without recent heartbeats transition to `phone_disconnected`.
- Picking mode prevents premature disconnection while the native gallery or camera is open.
- Stale sessions clean up their temporary upload directory.

```mermaid
stateDiagram-v2
  [*] --> Waiting
  Waiting --> Connected : "Phone pings"
  Connected --> Uploading : "Files uploaded"
  Uploading --> Completed : "All files received"
  Completed --> Connected : "Acknowledged by desktop"
  Connected --> Cancelled : "Desktop closes session"
  Connected --> PhoneDisconnected : "Heartbeat stale"
  PhoneDisconnected --> Connected : "Resume ping"
  PhoneDisconnected --> Cancelled : "Offline or abandoned"
  Uploading --> Cancelled : "App closing or offline"
```

**Diagram sources**
- [mobile_upload.py:1-120](file://backend/routers/mobile_upload.py#L1-L120)
- [mobile_upload.py:720-950](file://backend/routers/mobile_upload.py#L720-L950)
- [mobile_upload.py:950-1100](file://backend/routers/mobile_upload.py#L950-L1100)

**Section sources**
- [mobile_upload.py:1-120](file://backend/routers/mobile_upload.py#L1-L120)
- [mobile_upload.py:720-950](file://backend/routers/mobile_upload.py#L720-L950)
- [mobile_upload.py:950-1100](file://backend/routers/mobile_upload.py#L950-L1100)

### Job Mirroring Mechanism
When the desktop starts a conversion job for transferred files, it calls the session job endpoint to associate the job ID with the paired phone. The mobile page then polls the session status endpoint, which includes a job snapshot. The phone displays:
- A circular progress ring during processing.
- A download card when the job completes.
- A cancelled state when the job ends early or is dismissed.

Mirroring also works bidirectionally:
- If the desktop clears the queue, the phone clears its selection.
- If the desktop removes one file, the phone removes the matching item.
- If the phone dismisses the result card, the desktop hides its mirrored progress/download view.
- Reordering on the phone forces the desktop to re-ingest files in the new order.

```mermaid
flowchart TD
  DesktopStart["Desktop Starts Conversion Job"] --> LinkJob["POST /api/mobile/session/{id}/job"]
  LinkJob --> MirrorState["Session stores job_id + filename"]
  MirrorState --> PhonePoll["Phone polls /status"]
  PhonePoll --> JobSnapshot{"Job Snapshot Available?"}
  JobSnapshot -->|Processing| ShowProgress["Show Progress Ring"]
  JobSnapshot -->|Completed| ShowDownload["Show Download Card"]
  JobSnapshot -->|Cancelled| ClearMirror["Clear Mirrored View"]
  DesktopClear["Desktop Clears Queue"] --> ClearSignal["pending_clear + epoch bump"]
  ClearSignal --> PhoneClear["Phone resets selection"]
```

**Diagram sources**
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobileTransferModal.js:901-1284](file://frontend/scripts/mobileTransferModal.js#L901-L1284)
- [mobile_upload.py:820-950](file://backend/routers/mobile_upload.py#L820-L950)
- [mobile_upload.js:600-990](file://frontend/mobile/mobile_upload.js#L600-L990)

**Section sources**
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobileTransferModal.js:901-1284](file://frontend/scripts/mobileTransferModal.js#L901-L1284)
- [mobile_upload.py:820-950](file://backend/routers/mobile_upload.py#L820-L950)
- [mobile_upload.js:600-990](file://frontend/mobile/mobile_upload.js#L600-L990)

### Successful Transfer Example
A typical successful workflow looks like this:
1. The user selects an image-to-PDF tool on the desktop.
2. They tap “Send from Phone.”
3. The desktop creates a session and shows a QR code.
4. The user scans the QR code on their phone.
5. The mobile page loads with the tool’s theme and accepted formats.
6. The user chooses images from the gallery or takes a photo.
7. They tap “Send to Desktop.”
8. The phone uploads files and forwards progress.
9. The desktop detects completed files, fetches them, and hands them to the tool.
10. The tool starts converting, and the phone shows a mirrored progress ring.
11. When finished, the phone offers a download card for the converted PDF.

```mermaid
sequenceDiagram
  participant User as "User"
  participant Desktop as "Desktop"
  participant Phone as "Phone"
  participant Backend as "Backend"
  participant Tool as "Image to PDF"

  User->>Desktop: Select Image to PDF tool
  User->>Desktop: Tap Send from Phone
  Desktop->>Backend: Create session
  Desktop->>Phone: Show QR code
  Phone->>Backend: Load mobile page
  Phone->>Phone: Select images
  Phone->>Backend: Upload files
  Desktop->>Backend: Poll status
  Desktop->>Tool: Ingest files and convert
  Phone->>Backend: Poll status
  Backend-->>Phone: Job progress
  Phone->>Phone: Show progress ring
  Backend-->>Phone: Job completed
  Phone->>Phone: Show download card
```

**Diagram sources**
- [mobileTransferModal.js:201-360](file://frontend/scripts/mobileTransferModal.js#L201-L360)
- [mobileTransferModal.js:901-1284](file://frontend/scripts/mobileTransferModal.js#L901-L1284)
- [mobile_upload.py:720-820](file://backend/routers/mobile_upload.py#L720-L820)
- [mobile_upload.py:950-1100](file://backend/routers/mobile_upload.py#L950-L1100)
- [mobile_upload.js:990-1406](file://frontend/mobile/mobile_upload.js#L990-L1406)

## Dependency Analysis
The main runtime dependencies are:
- FastAPI and Uvicorn for the backend HTTP server.
- Python standard library modules for JSON, UUID, tempfile, shutil, socket, and time.
- The desktop frontend’s DOM APIs, Fetch API, Clipboard API, and optional QR generation through the desktop shell.
- The mobile browser’s File API, FileReader, XMLHttpRequest, visibility/page events, and sendBeacon.

```mermaid
graph LR
  MTM["mobileTransferModal.js"] --> MJM["mobileJobMirror.js"]
  MJM --> MUPY["mobile_upload.py"]
  MUJS["mobile_upload.js"] --> MUPY
  MUPY --> FastAPI["FastAPI Router"]
  MAINBE["main_backend.py"] --> Uvicorn["Uvicorn Server"]
  FastAPI --> Uvicorn
```

**Diagram sources**
- [mobileSession.js:1-6](file://frontend/scripts/mobileSession.js#L1-L6)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobileTransferModal.js:1-200](file://frontend/scripts/mobileTransferModal.js#L1-L200)
- [mobile_upload.py:1-120](file://backend/routers/mobile_upload.py#L1-L120)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

**Section sources**
- [mobileSession.js:1-6](file://frontend/scripts/mobileSession.js#L1-L6)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobileTransferModal.js:1-200](file://frontend/scripts/mobileTransferModal.js#L1-L200)
- [mobile_upload.py:1-120](file://backend/routers/mobile_upload.py#L1-L120)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

## Performance Considerations
- Polling frequency adapts to workload: the mobile page polls every 2 seconds when idle and every 750 milliseconds while a job is running.
- The desktop pairing panel polls every 1 second to detect incoming batches quickly.
- Upload progress is sent incrementally and deduplicated per batch ID to avoid older updates overwriting newer ones.
- Large multi-file uploads temporarily set picking mode so the session does not expire while the phone is backgrounded.
- File ingestion on the desktop occurs after acknowledgment, reducing duplicate processing during race conditions.
- Temporary upload directories are cleaned up when sessions become stale.

[No sources needed since this section provides general guidance]

## Security Considerations
- Local network communication: the backend computes a local IP address for mobile devices to reach the desktop. The default bind address is `0.0.0.0`, so firewall rules may need to allow inbound traffic on the configured port.
- Session isolation: each pairing session has a unique identifier and a dedicated temporary directory under the system temp folder.
- Input sanitization: tool names, text fields, colors, SVG icons, and filenames are validated or escaped before being used in responses or templates.
- File type enforcement: allowed extensions and accept attributes are enforced both on the mobile client and the backend.
- Camera safety: camera capture is only exposed when the backend determines the active tool accepts image input.
- Timeouts: sessions expire after 15 minutes; heartbeat staleness transitions inactive phones to disconnected state.
- No explicit per-file size limit is enforced in the analyzed router; large files rely on backend configuration, disk capacity, and network limits.

**Section sources**
- [mobile_upload.py:1-120](file://backend/routers/mobile_upload.py#L1-L120)
- [mobile_upload.py:720-820](file://backend/routers/mobile_upload.py#L720-L820)
- [mobile_upload.py:950-1100](file://backend/routers/mobile_upload.py#L950-L1100)
- [mobile_upload.py:1100-1340](file://backend/routers/mobile_upload.py#L1100-L1340)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

## Troubleshooting Guide

### Phone Cannot Open the QR Link
- Ensure the phone and desktop are on the same local network.
- Confirm the desktop firewall allows inbound TCP traffic on the backend port, usually `8765`.
- Use the desktop panel’s “Allow in Windows Firewall” button to request access when available.
- Verify the backend is listening on `0.0.0.0` or the expected host; the mobile URL includes the detected local IP and port.

**Section sources**
- [mobileTransferModal.js:201-360](file://frontend/scripts/mobileTransferModal.js#L201-L360)
- [mobile_upload.py:720-820](file://backend/routers/mobile_upload.py#L720-L820)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

### Connection Drops While Selecting Files
- Opening the gallery or camera can hide the mobile tab and emit visibility/page events. The mobile side deliberately avoids sending a disconnect beacon during picker use.
- The backend treats picker activity as protected until a resume ping arrives or the heartbeat becomes stale.
- If the phone remains disconnected too long, the session transitions to `phone_disconnected`.

**Section sources**
- [mobile_upload.js:200-600](file://frontend/mobile/mobile_upload.js#L200-L600)
- [mobile_upload.py:720-950](file://backend/routers/mobile_upload.py#L720-L950)

### Invalid File Format Errors
- The mobile page validates files against the session’s allowed extensions.
- If a file does not match, the UI shows a toast explaining the required format and may vibrate the device.
- The backend also rejects uploads that violate the tool contract.

**Section sources**
- [mobile_upload.js:990-1406](file://frontend/mobile/mobile_upload.js#L990-L1406)
- [mobile_upload.py:950-1100](file://backend/routers/mobile_upload.py#L950-L1100)

### Desktop Does Not Receive Uploaded Files
- Check whether the desktop pairing panel shows a connected badge.
- Confirm the backend status poll is returning `completed` with pending files.
- Verify the desktop acknowledges the batch after ingestion.
- Inspect browser console logs for transfer ingestion failures.

**Section sources**
- [mobileTransferModal.js:901-1284](file://frontend/scripts/mobileTransferModal.js#L901-L1284)
- [mobile_upload.py:950-1100](file://backend/routers/mobile_upload.py#L950-L1100)

### Job Progress or Download Card Does Not Appear
- Confirm the desktop linked the job to the session.
- Check that the mobile page is polling faster while a job runs.
- If the desktop cleared the queue, the mirrored job should be dismissed on the phone.

**Section sources**
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobileTransferModal.js:901-1284](file://frontend/scripts/mobileTransferModal.js#L901-L1284)
- [mobile_upload.js:600-990](file://frontend/mobile/mobile_upload.js#L600-L990)

### Browser Compatibility Issues
- The mobile page relies on modern features such as `fetch`, `FormData`, `FileReader`, `sendBeacon`, and event listeners for visibility and page lifecycle.
- Older browsers may fail silently on unsupported APIs.
- The desktop pairing panel retries backend requests during startup and handles QR generation through the desktop shell when available.

**Section sources**
- [mobile_upload.js:200-600](file://frontend/mobile/mobile_upload.js#L200-L600)
- [mobileTransferModal.js:201-360](file://frontend/scripts/mobileTransferModal.js#L201-L360)

## Conclusion
ToolCEO’s mobile transfer system connects a mobile browser to the desktop application through a secure, short-lived session. The desktop generates a QR-linked pairing URL, the mobile page handles file selection and upload, and the desktop ingests files into the active tool. Bidirectional mirroring keeps file queues, execution state, progress, and results synchronized across devices. The design favors reliable polling, strict session hygiene, and consistent UX across mobile and desktop, while leaving room for future enhancements such as configurable file size limits, stronger transport encryption, and richer error reporting.

[No sources needed since this section summarizes without analyzing specific files]