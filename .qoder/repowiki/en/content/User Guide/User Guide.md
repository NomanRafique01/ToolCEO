# User Guide

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [modules.json](file://modules.json)
- [backend/main.py](file://backend/main.py)
- [backend/routers/sse_progress.py](file://backend/routers/sse_progress.py)
- [frontend/index.html](file://frontend/index.html)
- [frontend/scripts/main.js](file://frontend/scripts/main.js)
- [frontend/scripts/navigation.js](file://frontend/scripts/navigation.js)
- [frontend/scripts/headerSearch.js](file://frontend/scripts/headerSearch.js)
- [frontend/scripts/searchEngine.js](file://frontend/scripts/searchEngine.js)
- [frontend/scripts/dropzone.js](file://frontend/scripts/dropzone.js)
- [frontend/scripts/mobileTransferModal.js](file://frontend/scripts/mobileTransferModal.js)
- [frontend/scripts/toolstate.js](file://frontend/scripts/toolstate.js)
- [frontend/scripts/documents.js](file://frontend/scripts/documents.js)
- [frontend/scripts/images.js](file://frontend/scripts/images.js)
- [frontend/scripts/ebooks.js](file://frontend/scripts/ebooks.js)
- [frontend/scripts/archives.js](file://frontend/scripts/archives.js)
- [frontend/scripts/allTools.js](file://frontend/scripts/allTools.js)
- [frontend/scripts/favourites.js](file://frontend/scripts/favourites.js)
- [frontend/scripts/recent.js](file://frontend/scripts/recent.js)
- [frontend/scripts/historyTracker.js](file://frontend/scripts/historyTracker.js)
- [frontend/scripts/toolFamily.js](file://frontend/scripts/toolFamily.js)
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
ToolCEO is an offline, local-first file conversion and manipulation application for Windows. It ships with 172 tools across Documents, Images, eBooks, and Archives. All processing runs locally on your machine; there are no required uploads, accounts, or subscriptions.

At a glance:
- **Documents (55 tools):** PDF utilities such as merge, split, compress, rotate, watermark, encrypt, extract, edit, plus two-way conversions between PDF, Word, Excel, PowerPoint, HTML, Markdown, plain text, OpenDocument formats, and CSV.
- **Images (27 tools):** Multi-format conversion among JPG, PNG, WebP, SVG, BMP, TIFF, ICO, GIF, TXT, and PDF, plus a smart batch compressor.
- **eBooks (42 tools):** Six conversion targets per source format across PDF, EPUB, MOBI, AZW3, FB2, TXT, and RTF.
- **Archives (48 tools):** Create, extract, convert, split, merge, inspect, duplicate, and protect archives such as ZIP, TAR, 7Z, RAR, and compressed variants.

The app combines an Electron desktop shell, a local FastAPI backend, and a modular frontend where each tool family has its own navigation, search integration, drag-and-drop handling, queue management, and progress monitoring.

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)

## Project Structure
From the user’s perspective, ToolCEO is organized around four major areas:

| Area | What you see | What it does |
|---|---|---|
| Dashboard | Sidebar, topbar, hero card, “Explore Tools” grid, recent panel | Entry point that loads category cards and navigates to tools |
| Category pages | Documents, Images, eBooks, Archives, Favorites, Recent, Modules, All Tools | Format-based browsing and tool selection |
| Active tool panel | Drop zone, file list, settings, convert button, progress bar | File ingestion, job submission, real-time progress, and result download |
| History and organization | Favourites, Recent, command-style search | Re-run past work, organize favorites, and discover tools instantly |

```mermaid
flowchart TD
    Start["Launch ToolCEO"] --> Shell["Electron App Shell<br/>index.html"]
    Shell --> Boot["Frontend Bootstrap<br/>main.js"]
    Boot --> Nav["Navigation & Category Rendering<br/>navigation.js"]
    Boot --> SearchUI["Header Search UI<br/>headerSearch.js"]
    Boot --> DropZone["Drop Zone & File Picker<br/>dropzone.js"]
    Boot --> Mobile["Mobile Transfer Modal<br/>mobileTransferModal.js"]
    Nav --> Categories["Category Pages<br/>documents / images / ebooks / archives"]
    SearchUI --> SearchEngine["Offline Fuse.js Index<br/>searchEngine.js"]
    DropZone --> ToolState["Active Tool & Queue State<br/>toolstate.js"]
    Mobile --> ToolState
    ToolState --> Backend["Local FastAPI Backend<br/>backend/main.py"]
    Backend --> SSE["SSE Progress & Download<br/>sse_progress.py"]
```

**Diagram sources**
- [frontend/index.html:1-50](file://frontend/index.html#L1-L50)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [frontend/scripts/navigation.js:1-80](file://frontend/scripts/navigation.js#L1-L80)
- [frontend/scripts/headerSearch.js:1-60](file://frontend/scripts/headerSearch.js#L1-L60)
- [frontend/scripts/dropzone.js:1-60](file://frontend/scripts/dropzone.js#L1-L60)
- [frontend/scripts/mobileTransferModal.js:1-40](file://frontend/scripts/mobileTransferModal.js#L1-L40)
- [backend/main.py:1-80](file://backend/main.py#L1-L80)
- [backend/routers/sse_progress.py:1-40](file://backend/routers/sse_progress.py#L1-L40)

**Section sources**
- [frontend/index.html:1-120](file://frontend/index.html#L1-L120)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [frontend/scripts/navigation.js:1-120](file://frontend/scripts/navigation.js#L1-L120)

## Core Components
This section summarizes the user-facing components that shape daily workflows.

### Dashboard and Navigation
- The dashboard shows a sidebar with categories such as Documents, Images, eBooks, Archives, Favorites, Recent, Modules, and All Tools.
- Clicking a category replaces the “Explore Tools” grid with that family’s format cards.
- A breadcrumb bar shows your current location, starting at Dashboard.
- Selecting a tool activates its dedicated panel and drop zone.

Key behaviors:
- Sidebar highlights the active category.
- Breadcrumb updates automatically.
- The dashboard panel adapts for Modules, Recent, and About views.
- Navigation resets the active tool when appropriate.

**Section sources**
- [frontend/scripts/navigation.js:1-200](file://frontend/scripts/navigation.js#L1-L200)

### Command-Style Search Interface
The header search bar provides instant discovery of all tools without opening menus.

How it works:
- Press the keyboard shortcut to open the search dropdown.
- Type keywords such as `pdf`, `compress`, `split`, `merge`, `jpg`, `epub`, `zip`, or `kindle`.
- Use category filter chips to limit results to document, image, ebook, or archive tools.
- Selected tools navigate directly into their category and activate the tool card.
- If a tool requires a missing module, the interface redirects you to the Modules page with context about which tool triggered the lock.

Search engine features:
- Offline fuzzy matching using Fuse.js.
- Keyword enrichment from tool labels, IDs, extensions, descriptions, families, tags, and synonyms.
- Suggested tools appear when the query is empty.
- Results are limited and include badges showing whether a tool is locked or what output format it produces.

**Section sources**
- [frontend/scripts/headerSearch.js:1-200](file://frontend/scripts/headerSearch.js#L1-L200)
- [frontend/scripts/searchEngine.js:1-225](file://frontend/scripts/searchEngine.js#L1-L225)

### File Ingestion Methods
ToolCEO supports three primary ways to load files:

| Method | How to use | Best for |
|---|---|---|
| Drag-and-drop | Drag one or more files onto the ToolCEO window or active drop zone | Fast, familiar workflow |
| File picker | Click the drop zone or tool-specific browse control to choose files through the OS dialog | Precise selection, folders, large batches |
| Mobile transfer via QR pairing | Open the “Send from Phone” panel inside the drop zone, scan the QR code with your phone, and send files over local Wi-Fi | Wireless input from mobile devices while keeping the desktop tool active |

Important details:
- Drag-and-drop routes files to the currently active tool when possible.
- Many tools have specialized handlers for specific file types.
- Archive tools, PDF tools, image converters, eBook converters, and document converters each receive dropped files through dedicated handlers.
- Mobile transfer pairs with the active tool and can infer multi-file support, reorder behavior, and mode toggles depending on the selected operation.

**Section sources**
- [frontend/scripts/dropzone.js:1-120](file://frontend/scripts/dropzone.js#L1-L120)
- [frontend/scripts/mobileTransferModal.js:1-120](file://frontend/scripts/mobileTransferModal.js#L1-L120)

### Batch Processing, Queue Management, and Real-Time Progress
ToolCEO treats every conversion as a background job:
- Jobs are tracked by unique identifiers.
- The active tool can render its own progress UI, while the global job bar shows other concurrent jobs.
- Server-Sent Events stream progress updates from the backend.
- Completed jobs expose a download endpoint for finished outputs.
- Running jobs can be cancelled.

Queue-related user behaviors:
- Starting a conversion submits a job and begins streaming progress.
- Progress events update percentage, state, filename, media type, and optional statistics like original size, compressed size, saved percentage, and destination directory.
- When a job completes, the UI can show a download card or automatic download depending on the tool.
- Failed jobs surface an error message.
- Duplicate jobs for the same tool and file are merged where possible.

**Section sources**
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [frontend/scripts/toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)

### History, Re-running Past Conversions, and Result Analysis
History records successful conversions so you can revisit them later.

What history provides:
- Conversion metadata including original filename, input format, output filename, category, and timestamp.
- A Recent page with visual tiles, formatted timestamps, status indicators, and size information.
- Category-aware styling for documents, images, eBooks, archives, data, audio, video, and more.
- Actions to open saved files or delete history entries.

How it is built:
- The frontend builds a conversion metadata object from the active tool, filenames, extensions, and category hints.
- The Electron main process persists this metadata to a SQLite database after a successful save.
- The Recent page renders thumbnails, icons, format badges, and status dots.

**Section sources**
- [frontend/scripts/historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [frontend/scripts/recent.js:1-200](file://frontend/scripts/recent.js#L1-L200)

### Favorites Organization
Favorites let you pin frequently used tools.

Features:
- Star icons on tool cards toggle favorite status.
- Favorites persist in browser storage.
- The Favorites sidebar route displays a grid of favorite tools.
- Removing a favorite removes it immediately from the view.
- Locked tools still display but redirect to the Modules page when selected.

**Section sources**
- [frontend/scripts/favourites.js:1-104](file://frontend/scripts/favourites.js#L1-L104)

### Recent Files Tracking
Recent tracks your last conversions and presents them as a browsable history page.

Highlights:
- Large thumbnail-style cards resembling an operating system explorer icon view.
- Category-specific visual themes and colors.
- Input-to-output format badges.
- Formatted date and time.
- Success or failure status dot.
- Hover actions to reveal folder access and deletion options.

**Section sources**
- [frontend/scripts/recent.js:1-200](file://frontend/scripts/recent.js#L1-L200)

### Module Discovery and On-Demand Engines
Some tools require heavy optional modules such as Office, OCR, Document, eBook, and Media engines.

User flow:
- Attempting to use a locked tool redirects you to the Modules page.
- The Modules page lists available modules, their purpose, and download status.
- Downloads run with real-time percentage progress.
- Once installed, modules are cached locally and do not require internet access again.

Module configuration:
- Available modules are defined in the app’s module manifest.
- Each module has a name, installation status, and download URL.

**Section sources**
- [modules.json:1-29](file://modules.json#L1-L29)
- [README.md:120-200](file://README.md#L120-L200)

## Architecture Overview
ToolCEO uses a layered architecture:

```mermaid
graph TB
    subgraph "Desktop Shell"
        UI["Electron UI<br/>index.html"]
        MainJS["Bootstrap<br/>main.js"]
        NavJS["Navigation<br/>navigation.js"]
        SearchJS["Header Search<br/>headerSearch.js"]
        EngineJS["Fuse Search Index<br/>searchEngine.js"]
        DropJS["Drop Zone<br/>dropzone.js"]
        MobileJS["Mobile Transfer<br/>mobileTransferModal.js"]
        StateJS["Tool & Job State<br/>toolstate.js"]
    end

    subgraph "Backend Service"
        FastAPI["FastAPI App<br/>backend/main.py"]
        SSE["Progress & Download<br/>routers/sse_progress.py"]
        Tools["Tool Routers<br/>documents / images / ebooks / archives"]
    end

    UI --> MainJS
    MainJS --> NavJS
    MainJS --> SearchJS
    MainJS --> DropJS
    MainJS --> MobileJS
    SearchJS --> EngineJS
    DropJS --> StateJS
    MobileJS --> StateJS
    StateJS --> FastAPI
    FastAPI --> SSE
    FastAPI --> Tools
```

**Diagram sources**
- [frontend/index.html:1-120](file://frontend/index.html#L1-L120)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [frontend/scripts/navigation.js:1-80](file://frontend/scripts/navigation.js#L1-L80)
- [frontend/scripts/headerSearch.js:1-60](file://frontend/scripts/headerSearch.js#L1-L60)
- [frontend/scripts/searchEngine.js:1-80](file://frontend/scripts/searchEngine.js#L1-L80)
- [frontend/scripts/dropzone.js:1-60](file://frontend/scripts/dropzone.js#L1-L60)
- [frontend/scripts/mobileTransferModal.js:1-60](file://frontend/scripts/mobileTransferModal.js#L1-L60)
- [frontend/scripts/toolstate.js:1-120](file://frontend/scripts/toolstate.js#L1-L120)
- [backend/main.py:1-120](file://backend/main.py#L1-L120)
- [backend/routers/sse_progress.py:1-60](file://backend/routers/sse_progress.py#L1-L60)

## Detailed Component Analysis

### Dashboard Layout and Navigation Patterns
The dashboard is the central hub. Its layout includes:
- A fixed sidebar for navigation.
- A topbar containing the search interface and app controls.
- A hero area that adapts when a tool is active.
- An “Explore Tools” container that swaps category grids.
- Optional panels for Modules, Recent, and About.

Navigation pattern:
1. Click a sidebar item.
2. Navigation updates the sidebar highlight and breadcrumb.
3. The explore section either restores the default grid or renders a category renderer.
4. Selecting a tool card sets the active tool and scrolls to the drop zone.
5. Locked tools redirect to the Modules page instead of running the tool.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Nav as "navigation.js"
    participant Panel as "Explore Section"
    participant Tool as "Active Tool State"

    User->>Nav: "Click Documents"
    Nav->>Panel: "Render document format cards"
    User->>Tool: "Select Merge PDFs"
    Tool->>Panel: "Activate tool UI and drop zone"
    User->>Tool: "Drag files"
    Tool->>Tool: "Route files to handler"
```

**Diagram sources**
- [frontend/scripts/navigation.js:1-120](file://frontend/scripts/navigation.js#L1-L120)
- [frontend/scripts/toolstate.js:1-80](file://frontend/scripts/toolstate.js#L1-L80)
- [frontend/scripts/dropzone.js:1-80](file://frontend/scripts/dropzone.js#L1-L80)

**Section sources**
- [frontend/scripts/navigation.js:1-200](file://frontend/scripts/navigation.js#L1-L200)

### Command-Style Search Flow
The search interface follows a fast path from typing to tool activation.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Header as "headerSearch.js"
    participant Engine as "searchEngine.js"
    participant Nav as "navigation.js"
    participant Tool as "toolstate.js"

    User->>Header: "Open search and type keyword"
    Header->>Engine: "searchTools(query, filter)"
    Engine-->>Header: "Matched tools"
    Header->>Header: "Render dropdown and badges"
    User->>Header: "Select tool"
    Header->>Header: "Check module lock"
    alt "Tool is locked"
        Header->>Nav: "Navigate to Modules"
    else "Tool is available"
        Header->>Nav: "Navigate to category"
        Nav->>Tool: "Activate tool"
    end
```

**Diagram sources**
- [frontend/scripts/headerSearch.js:1-200](file://frontend/scripts/headerSearch.js#L1-L200)
- [frontend/scripts/searchEngine.js:1-225](file://frontend/scripts/searchEngine.js#L1-L225)
- [frontend/scripts/navigation.js:1-120](file://frontend/scripts/navigation.js#L1-L120)
- [frontend/scripts/toolstate.js:1-80](file://frontend/scripts/toolstate.js#L1-L80)

**Section sources**
- [frontend/scripts/headerSearch.js:1-318](file://frontend/scripts/headerSearch.js#L1-L318)
- [frontend/scripts/searchEngine.js:1-225](file://frontend/scripts/searchEngine.js#L1-L225)

### File Ingestion Sequence
Files enter ToolCEO through multiple paths, all converging on the active tool’s handler.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Drop as "dropzone.js"
    participant Handler as "Tool-Specific Handler"
    participant State as "toolstate.js"
    participant Backend as "FastAPI"

    User->>Drop: "Drag file or click file picker"
    Drop->>Handler: "Dispatch picked file(s)"
    Handler->>State: "Set active tool and background job"
    State->>Backend: "Submit conversion request"
    Backend-->>State: "Job ID and initial state"
    State->>Backend: "Subscribe to SSE progress"
    Backend-->>State: "Stream progress updates"
    Backend-->>State: "Complete or error event"
    State->>Handler: "Show result or error"
```

**Diagram sources**
- [frontend/scripts/dropzone.js:1-120](file://frontend/scripts/dropzone.js#L1-L120)
- [frontend/scripts/toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [backend/routers/sse_progress.py:1-80](file://backend/routers/sse_progress.py#L1-L80)

**Section sources**
- [frontend/scripts/dropzone.js:1-2529](file://frontend/scripts/dropzone.js#L1-L2529)

### Mobile Transfer via QR Code Pairing
Mobile transfer integrates directly into the drop zone rather than opening a separate window.

Workflow:
1. Open the “Send from Phone” panel inside the drop zone.
2. Scan the displayed QR code with your phone.
3. Send files from the mobile upload interface.
4. Files are ingested into the currently active desktop tool.
5. The session stays alive while paired, blocking unrelated tool switches until disconnected.

Behavioral safeguards:
- If the network is offline, the interface warns before opening the modal.
- If another tool is already active, the interface asks you to disconnect first.
- The paired session remembers the active tool label and tool ID.
- Mobile progress mirrors desktop job state.

```mermaid
sequenceDiagram
    participant Desktop as "Desktop Tool"
    participant Modal as "mobileTransferModal.js"
    participant Phone as "Mobile Upload Page"
    participant Backend as "Local API"

    Desktop->>Modal: "Open Send from Phone"
    Modal->>Desktop: "Generate QR and tool theme"
    Phone->>Backend: "Pair and upload files"
    Backend-->>Modal: "Session and file metadata"
    Modal->>Desktop: "Ingest files into active tool"
    Note over Modal,Desktop: "Switch guard prevents unrelated tool changes while paired"
```

**Diagram sources**
- [frontend/scripts/mobileTransferModal.js:1-120](file://frontend/scripts/mobileTransferModal.js#L1-L120)
- [frontend/scripts/dropzone.js:1-80](file://frontend/scripts/dropzone.js#L1-L80)
- [backend/main.py:120-199](file://backend/main.py#L120-L199)

**Section sources**
- [frontend/scripts/mobileTransferModal.js:1-1304](file://frontend/scripts/mobileTransferModal.js#L1-L1304)

### Documents Category
Documents contains 55 tools grouped into:
- PDF tools: merge, split, compress, encrypt/decrypt, rotate/delete pages, extractor, watermark, editor.
- PDF conversions: PDF to Word, Excel, HTML, TXT, PPT, images, and images to PDF.
- Word, Excel, PowerPoint, Text, OpenDocument, and CSV converters.

User patterns:
- Choose a PDF utility or conversion card.
- Drop or pick files.
- Configure tool-specific options.
- Run the conversion and monitor progress.
- Download or save the result.

Best practices:
- For scanned PDFs requiring OCR, install the OCR module if prompted.
- For large spreadsheets or presentations, ensure sufficient RAM.
- Use split or extract tools to reduce file size before compression when needed.

**Section sources**
- [frontend/scripts/documents.js:1-200](file://frontend/scripts/documents.js#L1-L200)
- [backend/main.py:20-120](file://backend/main.py#L20-L120)

### Images Category
Images contains 27 tools supporting:
- JPG conversions to PNG, WebP, PDF, BMP, TIFF, ICO, GIF, TXT.
- PNG conversions to JPG, WebP, PDF, BMP, TIFF, ICO, TXT.
- WebP conversions to JPG, PNG, PDF, BMP, TIFF, ICO, TXT.
- SVG conversions to PNG, JPG, WebP, PDF.
- Smart image compressor with quality control and batch resizing.

User patterns:
- Pick a format-specific converter or the compressor.
- Load single or multiple images.
- Adjust quality or target format.
- Monitor per-image or batch progress.
- Download individual or batch results.

Best practices:
- Use the compressor for bulk optimization before sharing or publishing.
- Convert to WebP for modern web delivery.
- Keep originals safe; ToolCEO writes new outputs rather than overwriting inputs.

**Section sources**
- [frontend/scripts/images.js:1-200](file://frontend/scripts/images.js#L1-L200)
- [backend/main.py:80-160](file://backend/main.py#L80-L160)

### eBooks Category
eBooks contains 42 tools providing six conversion targets for each of seven formats:
- PDF, EPUB, MOBI, AZW3, FB2, TXT, RTF.

User patterns:
- Select a source format from the eBooks landing page.
- Choose a target format.
- Load one or more eBook files.
- Run the conversion.
- Save or download the converted book.

Notes:
- eBook conversion relies on the optional eBook module.
- Some formats may lose layout fidelity depending on source content.
- Plain-text and rich-text formats behave differently from structured e-book formats.

**Section sources**
- [frontend/scripts/ebooks.js:1-200](file://frontend/scripts/ebooks.js#L1-L200)
- [modules.json:1-29](file://modules.json#L1-L29)

### Archives Category
Archives contains 48 tools covering:
- Create archives from files or folders.
- Extract archives into folders.
- Convert between archive formats.
- Split and merge multi-part archives.
- Inspect, duplicate, and protect archives with passwords.

User patterns:
- Navigate to Archives.
- Choose Create, Extract, Convert, Split, Merge, Inspect, Duplicate, or Protect.
- Load archive files.
- Configure output format, password, split size, or merge order.
- Run and monitor progress.

Best practices:
- Use Extract for inspection before converting.
- Preserve part numbers when splitting multi-volume archives.
- Use strong passwords for protected archives.
- Verify integrity after merging split archives.

**Section sources**
- [frontend/scripts/archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [backend/main.py:140-199](file://backend/main.py#L140-L199)

### Batch Processing and Queue Management
Batch operations are handled through the background job system.

```mermaid
flowchart TD
    Start(["Start Conversion"]) --> Submit["Submit Background Job"]
    Submit --> Track["Track Job in Memory"]
    Track --> Stream["Connect to SSE Progress"]
    Stream --> Running{"State is running?"}
    Running -->|Yes| Update["Update Progress UI"]
    Update --> Running
    Running -->|No| Terminal{"State is done or error?"}
    Terminal -->|Done| Download["Expose Download Endpoint"]
    Terminal -->|Error| ShowError["Show Error Message"]
    Download --> End(["End"])
    ShowError --> End
```

**Diagram sources**
- [frontend/scripts/toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [frontend/scripts/toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### History and Result Analysis
History helps you analyze past conversions and re-run workflows.

```mermaid
flowchart TD
    Convert["Conversion Completes"] --> Meta["Build Conversion Metadata<br/>historyTracker.js"]
    Meta --> Persist["Main Process Saves to SQLite"]
    Persist --> Recent["Recent Page Renders History<br/>recent.js"]
    Recent --> Analyze["Analyze Input, Output, Size, Status"]
    Analyze --> ReRun["Reopen or Reuse Past Workflow"]
```

**Diagram sources**
- [frontend/scripts/historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [frontend/scripts/recent.js:1-200](file://frontend/scripts/recent.js#L1-L200)

**Section sources**
- [frontend/scripts/historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [frontend/scripts/recent.js:1-200](file://frontend/scripts/recent.js#L1-L200)

### Favorites and Recent Workflows
Favorites and Recent serve different organizational needs:

| Feature | Purpose | Interaction |
|---|---|---|
| Favorites | Quick access to preferred tools | Star/unstar tool cards; open Favorites sidebar |
| Recent | Review past conversions | Browse recent history cards; open or delete entries |
| All Tools | Browse every tool family | Filter by category pills and counts |
| Search | Discover tools by keyword, format, or synonym | Type in header search; filter by category |

**Section sources**
- [frontend/scripts/favourites.js:1-104](file://frontend/scripts/favourites.js#L1-L104)
- [frontend/scripts/recent.js:1-200](file://frontend/scripts/recent.js#L1-L200)
- [frontend/scripts/allTools.js:1-200](file://frontend/scripts/allTools.js#L1-L200)

## Dependency Analysis
The frontend bootstrap wires together navigation, search, drop zone, mobile transfer, notifications, module downloads, favorites, history tracking, recent widget, vault file handling, and search engine initialization.

```mermaid
graph LR
    Main["main.js"] --> Nav["navigation.js"]
    Main --> Drop["dropzone.js"]
    Main --> Quick["quickconvert.js"]
    Main --> Notify["notificationBanner.js"]
    Main --> Vault["vaultFileHandler.js"]
    Main --> Modules["moduleDownload.js"]
    Main --> Fav["favourites.js"]
    Main --> Hist["historyTracker.js"]
    Main --> Recent["recentWidget.js"]
    Main --> HeaderSearch["headerSearch.js"]
    Main --> SearchEngine["searchEngine.js"]
```

**Diagram sources**
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)

**Section sources**
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)

## Performance Considerations
- **Local processing:** All conversions run on your hardware, avoiding network latency and remote server limits.
- **Background jobs:** Long-running conversions do not freeze the UI because they run asynchronously and stream progress.
- **Modular engines:** Heavy optional modules are downloaded once and cached locally.
- **Memory and disk:** There are no enforced file-size limits; performance depends on available RAM, CPU, and disk space.
- **Large batches:** Prefer batching similar conversions together, then reviewing results through the Recent page or tool-specific output locations.
- **Module installation:** Install only the modules you need to keep the base installer lean.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Tool is locked or redirects to Modules | Required optional module is not installed | Open the Modules page and install the indicated module |
| Mobile transfer shows “offline” | Network connectivity issue | Connect to the internet and try again |
| Mobile transfer blocks switching tools | Active phone-pairing session | Disconnect the mobile session before changing tools |
| Progress never updates | Backend connection or SSE issue | Restart ToolCEO and retry the conversion |
| Download fails after completion | Job not fully ready or missing result | Wait briefly, refresh the job, or rerun the conversion |
| Search returns no results | Query too narrow or unsupported synonym | Try broader keywords such as format names or common actions |
| Large batch slows down | Resource constraints | Reduce batch size, free disk space, or close memory-heavy applications |

**Section sources**
- [frontend/scripts/mobileTransferModal.js:1-120](file://frontend/scripts/mobileTransferModal.js#L1-L120)
- [backend/routers/sse_progress.py:60-128](file://backend/routers/sse_progress.py#L60-L128)
- [frontend/scripts/headerSearch.js:120-220](file://frontend/scripts/headerSearch.js#L120-L220)

## Conclusion
ToolCEO offers a complete offline toolkit for everyday file workflows. You can discover tools through the sidebar, All Tools directory, or command-style search; ingest files by dragging, picking, or transferring from a phone; run conversions in the background; and track progress, results, and history. Organize your most-used tools with Favorites and review past work through Recent. With 172 local tools and modular optional engines, ToolCEO is designed for privacy, speed, and repeatable productivity.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Quick Reference: Major Tool Categories

| Category | Count | Typical Operations |
|---|---:|---|
| Documents | 55 | PDF utilities, Word/Excel/PowerPoint/OpenDocument/CSV/TXT conversions |
| Images | 27 | JPG/PNG/WebP/SVG conversions, compression, PDF embedding |
| eBooks | 42 | PDF/EPUB/MOBI/AZW3/FB2/TXT/RTF cross-format conversions |
| Archives | 48 | Create/extract/convert/split/merge/inspect/duplicate/protect archives |

**Section sources**
- [README.md:80-160](file://README.md#L80-L160)

### Color and Family Mapping
Tool families share consistent color themes:
- Documents: Red
- Images: Purple
- Audio: Orange
- Video: Sky Blue
- eBooks: Amber
- Archives: Lime
- Data: Teal

These colors appear in cards, badges, previews, and history tiles to help you identify tool families quickly.

**Section sources**
- [frontend/scripts/toolFamily.js:1-140](file://frontend/scripts/toolFamily.js#L1-L140)
- [frontend/scripts/recent.js:80-160](file://frontend/scripts/recent.js#L80-L160)