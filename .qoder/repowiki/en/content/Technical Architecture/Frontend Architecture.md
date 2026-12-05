# Frontend Architecture

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [README.md](file://README.md)
- [electron/main.js](file://electron/main.js)
- [electron/preload.js](file://electron/preload.js)
- [electron/database.js](file://electron/database.js)
- [frontend/index.html](file://frontend/index.html)
- [frontend/scripts/main.js](file://frontend/scripts/main.js)
- [frontend/scripts/navigation.js](file://frontend/scripts/navigation.js)
- [frontend/scripts/fileState.js](file://frontend/scripts/fileState.js)
- [frontend/scripts/toolstate.js](file://frontend/scripts/toolstate.js)
- [frontend/scripts/dropzone.js](file://frontend/scripts/dropzone.js)
- [frontend/scripts/modules.js](file://frontend/scripts/modules.js)
- [frontend/scripts/moduleDownload.js](file://frontend/scripts/moduleDownload.js)
- [frontend/scripts/vaultFileHandler.js](file://frontend/scripts/vaultFileHandler.js)
- [backend/main.py](file://backend/main.py)
- [backend/routers/sse_progress.py](file://backend/routers/sse_progress.py)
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
ToolCEO is an Electron desktop application that provides 172 offline file conversion tools for documents, images, eBooks, and archives. The frontend architecture separates responsibilities across three major layers:

- **Electron main process**: owns the native window lifecycle, OS-level integration (file associations, shell access, dialogs), module download/installation, and local SQLite history storage.
- **Renderer process**: renders the web-based UI, manages user interactions, maintains in-memory state for tools and background jobs, and dynamically loads per-tool conversion interfaces.
- **Python backend**: a FastAPI service running locally on `127.0.0.1`, handling actual conversions, background job execution, Server-Sent Events progress streaming, and result downloads.

The renderer never accesses Node APIs directly. Instead, it uses a small IPC bridge exposed through `electron/preload.js` as `window.toolceo` and `window.electronAPI`. Configuration such as the backend URL is also centralized in preload as `window.toolceoConfig`.

This document explains how these boundaries are enforced, how navigation and tool loading work, how files flow from drag-and-drop into the Python backend, and how native features like `.tceo` vault files and module installation integrate with the UI.

## Project Structure
The repository organizes the frontend around four primary areas:

| Area | Responsibility | Key paths |
|---|---|---|
| Electron shell | Main process, preload bridge, SQLite database | `electron/main.js`, `electron/preload.js`, `electron/database.js` |
| Web entry and layout | HTML template, CSS load order, splash screen | `frontend/index.html` |
| Frontend runtime scripts | Navigation, dropzone, modules, state management, tool families | `frontend/scripts/*` |
| Tool UI components | Per-format conversion panels and shared progress utilities | `frontend/tools/**` |
| Python backend | FastAPI routers, job queue, SSE progress | `backend/main.py`, `backend/routers/*` |

```mermaid
graph TB
  App["Electron App<br/>package.json"] --> Main["Main Process<br/>electron/main.js"]
  App --> Preload["Preload Bridge<br/>electron/preload.js"]
  App --> Renderer["Renderer UI<br/>frontend/index.html"]
  Renderer --> Scripts["Frontend Scripts<br/>frontend/scripts/*"]
  Scripts --> Tools["Tool Panels<br/>frontend/tools/**"]
  Scripts --> State["In-Memory State<br/>toolstate.js / fileState.js"]
  Scripts --> Backend["Local HTTP Backend<br/>backend/main.py"]
  Main --> Native["Native OS Features<br/>dialogs, shell, file association"]
  Main --> Database["SQLite History<br/>electron/database.js"]
  Main --> Modules["Module Download/Install"]
  Preload --> Bridge["IPC Surface<br/>toolceo / electronAPI"]
  Scripts --> Bridge
  Bridge --> Main
```

**Diagram sources**
- [package.json:1-20](file://package.json#L1-L20)
- [electron/main.js:1-60](file://electron/main.js#L1-L60)
- [electron/preload.js:1-40](file://electron/preload.js#L1-L40)
- [frontend/index.html:1-40](file://frontend/index.html#L1-L40)

**Section sources**
- [package.json:1-108](file://package.json#L1-L108)
- [README.md:1-120](file://README.md#L1-L120)

## Core Components
The frontend’s runtime is bootstrapped by `frontend/scripts/main.js`, which initializes navigation, search, dropzone, notifications, module download panel, favourites, history, recent widgets, header search, and vault-file handling after DOM content loads. Navigation is the central orchestrator: it maps category labels to renderers, updates breadcrumbs, highlights sidebar items, and swaps the “Explore Tools” grid.

Key component responsibilities:

| Component | Role | Important behaviors |
|---|---|---|
| Entry bootstrap | Starts all UI subsystems | Loads navigation first; pre-warms search; hides splash screen after minimum display time |
| Navigation | Sidebar and page routing | Maps categories to renderers; manages breadcrumb, active tool, dashboard visibility |
| File state | Persists selected files per tool | Supports replace/append mode, deduplication, drop-zone snapshot restore |
| Active tool state | Tracks current conversion interface | Emits change listeners, blocks switches via optional guard, coordinates background jobs |
| Dropzone | Handles drag-and-drop and file selection | Dispatches picked files to the correct tool handler |
| Module system | Renders installable engines | Coordinates two-step download and install workflow through Electron IPC |
| Vault file handler | Opens `.tceo` files from OS or CLI | Navigates to Encrypt/Decrypt tool and loads the file via IPC |

**Section sources**
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [frontend/scripts/navigation.js:1-60](file://frontend/scripts/navigation.js#L1-L60)
- [frontend/scripts/fileState.js:1-60](file://frontend/scripts/fileState.js#L1-L60)
- [frontend/scripts/toolstate.js:1-40](file://frontend/scripts/toolstate.js#L1-L40)
- [frontend/scripts/dropzone.js:1-40](file://frontend/scripts/dropzone.js#L1-L40)
- [frontend/scripts/modules.js:1-40](file://frontend/scripts/modules.js#L1-L40)
- [frontend/scripts/vaultFileHandler.js:1-40](file://frontend/scripts/vaultFileHandler.js#L1-L40)

## Architecture Overview
ToolCEO follows a layered Electron architecture with strict separation between renderer and main processes.

```mermaid
graph TB
  subgraph "Electron Main Process"
    M1["Window & Lifecycle"]
    M2["OS Integration<br/>shell, dialog, file association"]
    M3["Module Manager<br/>download + install"]
    M4["SQLite History<br/>electron/database.js"]
  end

  subgraph "Renderer Process"
    R1["HTML/CSS Shell<br/>frontend/index.html"]
    R2["Navigation & Pages"]
    R3["Tool Panels<br/>documents, images, ebooks, archives"]
    R4["In-Memory State<br/>active tool, background jobs, file state"]
    R5["HTTP Client<br/>fetch + EventSource"]
  end

  subgraph "Local Backend"
    B1["FastAPI Application<br/>backend/main.py"]
    B2["Conversion Routers"]
    B3["SSE Progress<br/>/api/progress/{job_id}"]
    B4["Result Download<br/>/api/download/{job_id}"]
  end

  R5 --> B1
  B1 --> B2
  B1 --> B3
  B1 --> B4

  R2 --> R3
  R3 --> R4
  R3 --> R5

  R4 --> M3
  R4 --> M4

  R1 --- R2
  R1 --- R3
```

**Diagram sources**
- [frontend/index.html:1-40](file://frontend/index.html#L1-L40)
- [frontend/scripts/navigation.js:1-60](file://frontend/scripts/navigation.js#L1-L60)
- [frontend/scripts/toolstate.js:1-40](file://frontend/scripts/toolstate.js#L1-L40)
- [backend/main.py:1-80](file://backend/main.py#L1-L80)
- [backend/routers/sse_progress.py:1-40](file://backend/routers/sse_progress.py#L1-L40)

### Process Boundaries
- **Renderer-only concerns**: DOM manipulation, CSS styling, user interaction, tool-specific UI logic, in-memory state, HTTP requests, SSE event listening.
- **Main-process-only concerns**: creating and managing the browser window, registering `.tceo` file associations, opening external URLs or files, showing native dialogs, reading local files, writing SQLite history, downloading and installing modules, controlling firewall/network behavior where needed.
- **Shared boundary**: the preload bridge exposes only allowlisted functions. The renderer cannot import Node modules or call `require()`.

### Data Flow Summary
1. User interacts with the renderer UI.
2. Renderer calls `window.toolceo` or `window.electronAPI` to perform a privileged action.
3. Preload forwards the call over IPC to the main process.
4. Main performs native operations and optionally emits events back to the renderer.
5. For conversions, renderer sends HTTP requests to `http://127.0.0.1:8765`.
6. Backend runs the conversion, streams progress via SSE, and returns results through `/api/download`.

**Section sources**
- [electron/preload.js:1-40](file://electron/preload.js#L1-L40)
- [backend/main.py:60-120](file://backend/main.py#L60-L120)

## Detailed Component Analysis

### Electron Main Process
The main process starts by importing Electron primitives, path utilities, file system access, child process spawning, SQLite history, and ZIP handling. It handles Squirrel Windows installer/update/uninstall events, registers a single-instance lock, extracts `.tceo` paths from command-line arguments, and routes second-instance or macOS `open-file` events to the renderer through IPC.

Key responsibilities:
- Desktop integration and single-instance locking.
- `.tceo` file association and cold-start handling.
- IPC handlers for saving files, selecting directories, opening paths, showing items in folders, reading local files, QR generation, network IP retrieval, and firewall access.
- Module download and install lifecycle.
- Conversion history persistence using SQLite.

```mermaid
flowchart TD
  Start(["App Launch"]) --> SingleInstance["Single Instance Lock"]
  SingleInstance --> ArgScan["Extract .tceo Path From argv"]
  ArgScan --> Ready{"Main Window Ready?"}
  Ready -->|No| Queue["Queue Pending .tceo Path"]
  Ready -->|Yes| InitHandlers["Register IPC Handlers"]
  InitHandlers --> OSIntegration["OS Integration<br/>file association, shell, dialogs"]
  OSIntegration --> ModuleLifecycle["Module Download/Install"]
  ModuleLifecycle --> DBInit["Initialize SQLite History"]
  DBInit --> Run(["Run App"])
```

**Diagram sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [electron/database.js:1-60](file://electron/database.js#L1-L60)

**Section sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [electron/database.js:1-60](file://electron/database.js#L1-L60)

### Preload IPC Bridge
The preload script is the security boundary. It exposes two global objects:

| Object | Purpose | Example capabilities |
|---|---|---|
| `window.toolceo` | Safe IPC surface for file and OS actions | Save to downloads, save-as dialog, directory picker, open path, open external URL, show item in folder, read local file, read clipboard file, generate QR code, get network IP, request firewall access, subscribe to vault-file-open, handle app closing handshake |
| `window.electronAPI` | Module and database IPC surface | Read/write modules JSON, build info, start/cancel/resume module download, subscribe to download/install progress and completion/error events, add/get/delete conversion records, check file existence, show file icon, select directory |
| `window.toolceoConfig` | Frontend configuration | Default backend port and URL |

```mermaid
sequenceDiagram
  participant UI as "Renderer UI"
  participant Bridge as "Preload Bridge"
  participant Main as "Electron Main"
  participant FS as "File System"
  participant Shell as "OS Shell"

  UI->>Bridge: "readLocalFile(filePath)"
  Bridge->>Main: "IPC 'read-local-file'"
  Main->>FS: "Read local file"
  FS-->>Main: "Buffer, name, size"
  Main-->>Bridge: "{ ok, buffer, name, size }"
  Bridge-->>UI: "Resolved file metadata"

  UI->>Bridge: "openExternal(url)"
  Bridge->>Main: "IPC 'shell:openExternal'"
  Main->>Shell: "Open URL in default browser"
```

**Diagram sources**
- [electron/preload.js:1-40](file://electron/preload.js#L1-L40)
- [electron/preload.js:40-170](file://electron/preload.js#L40-L170)

**Section sources**
- [electron/preload.js:1-170](file://electron/preload.js#L1-L170)

### Web-Based UI Structure
The renderer’s root HTML defines the application title, viewport, and CSS load order. Styles are loaded in a deliberate sequence: base variables and reset, layout shells, sidebar, dashboard, category panels, cards, mobile transfer styles, then tool-specific stylesheets. A splash overlay with an animated icon square is shown while initialization completes.

Important structure characteristics:
- All conversion tool styles are explicitly included so the UI can render without server-side rendering.
- The splash screen is hidden after the DOM bootstrap finishes and a minimum display duration has elapsed.
- The application uses a dark theme with custom properties defined in base styles.

```mermaid
flowchart TD
  Html["index.html"] --> BaseCss["base.css"]
  Html --> LayoutCss["layout.css"]
  Html --> SidebarCss["sidebar.css"]
  Html --> DashboardCss["dashboard.css"]
  Html --> CategoryCss["category styles"]
  Html --> CardsCss["cards.css"]
  Html --> ToolCss["tool-specific styles"]
  Html --> Splash["Splash Screen Overlay"]
  Splash --> Boot["DOMContentLoaded"]
  Boot --> MainJs["frontend/scripts/main.js"]
```

**Diagram sources**
- [frontend/index.html:1-40](file://frontend/index.html#L1-L40)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)

**Section sources**
- [frontend/index.html:1-80](file://frontend/index.html#L1-L80)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)

### Modular Tool Panel System
ToolCEO uses a dynamic tool panel system rather than one monolithic converter. Each conversion family has its own directory under `frontend/tools`, and each format target often has its own JavaScript file. The dropzone imports many specific handlers and dispatches dropped files to them based on the active tool.

Key patterns:
- **Category renderers**: `navigation.js` maps category labels like Documents, Images, Ebooks, Archives to renderer functions.
- **Format cards**: category pages render clickable cards representing supported formats.
- **Tool view functions**: some categories expose a function to render a specific tool view inside the explore section.
- **Dropzone dispatcher**: `dropzone.js` imports tool-specific handlers and selects the right one when files are dropped.
- **Locked tool redirection**: if a tool requires a heavy engine, navigation redirects to the Modules page instead of allowing immediate use.

```mermaid
classDiagram
  class Navigation {
    +CATEGORY_RENDERERS
    +initNavigation()
    +activateNav(label)
    +setBreadcrumb(segments)
  }

  class Dropzone {
    +handleDragOver()
    +handleDrop(files)
    +dispatchToFileHandler(tool, files)
  }

  class ToolPanel {
    +id
    +label
    +handleFilesPicked(files)
    +removePanel()
  }

  class ModuleSystem {
    +MODULES
    +renderModules(container)
    +navigateToModule(moduleId, toolLabel)
  }

  Navigation --> Dropzone : "updates active tool"
  Dropzone --> ToolPanel : "invokes handler"
  Navigation --> ModuleSystem : "redirects locked tools"
```

**Diagram sources**
- [frontend/scripts/navigation.js:1-60](file://frontend/scripts/navigation.js#L1-L60)
- [frontend/scripts/dropzone.js:1-40](file://frontend/scripts/dropzone.js#L1-L40)
- [frontend/scripts/modules.js:1-40](file://frontend/scripts/modules.js#L1-L40)

**Section sources**
- [frontend/scripts/navigation.js:1-120](file://frontend/scripts/navigation.js#L1-L120)
- [frontend/scripts/dropzone.js:1-80](file://frontend/scripts/dropzone.js#L1-L80)
- [frontend/scripts/modules.js:1-120](file://frontend/scripts/modules.js#L1-L120)

### Navigation System
Navigation is responsible for:
- Mapping category labels to renderers.
- Updating sidebar highlight, page title, and breadcrumb bar.
- Swapping the explore-section content.
- Resetting active tool state for certain views like Recent, Favorites, and About.
- Scrolling the fixed main content area to bring the new tool grid into view.
- Wiring category scripts to redirect locked tools to the Modules page.

```mermaid
flowchart TD
  Click["User Clicks Sidebar Item"] --> Lookup["Lookup CATEGORY_RENDERERS[label]"]
  Lookup --> HasRenderer{"Renderer Exists?"}
  HasRenderer -->|Yes| Render["Call category renderer"]
  HasRenderer -->|No| Restore["Restore original Explore Tools grid"]
  Render --> UpdateUI["Update breadcrumb, title, dashboard classes"]
  Restore --> UpdateUI
  UpdateUI --> Scroll["Scroll explore section into view"]
```

**Diagram sources**
- [frontend/scripts/navigation.js:1-120](file://frontend/scripts/navigation.js#L1-L120)

**Section sources**
- [frontend/scripts/navigation.js:1-200](file://frontend/scripts/navigation.js#L1-L200)

### State Management Approach
ToolCEO does not use a centralized framework store. Instead, it uses focused in-memory modules:

| State Module | Stored Data | Lifetime |
|---|---|---|
| `toolstate.js` | Active tool object, background job map, listeners, switch guards | Renderer lifetime |
| `fileState.js` | Selected files per tool, drop-zone snapshots, restoration flags | Tool lifetime unless consumed or cleared |
| `moduleDownload.js` | Current module operation phase, progress, pause/resume state | Operation lifetime |
| `notificationStore.js` | Temporary UI notifications | Short-lived UI state |

Background job state supports:
- Unique job keys via `jobId` or generated `clientId`.
- Deduplication and migration from client-generated IDs to backend-provided IDs.
- Terminal-state notification tracking.
- SSE stream cleanup when replacing or clearing jobs.
- Mirroring to paired mobile devices.

File state supports:
- Replace or append modes.
- Deduplication by filename, size, modification time, and MIME type.
- Drop-zone HTML snapshots to preserve UI state across navigation.
- Restoration suppression during initial file recovery.

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Selecting : "files dropped or selected"
  Selecting --> Running : "conversion submitted"
  Running --> Done : "SSE reports done"
  Running --> Error : "SSE reports error"
  Running --> Cancelled : "user cancels"
  Done --> Idle : "navigate away or clear"
  Error --> Idle : "dismiss and clear"
  Cancelled --> Idle : "clear job state"
```

**Diagram sources**
- [frontend/scripts/toolstate.js:1-120](file://frontend/scripts/toolstate.js#L1-L120)
- [frontend/scripts/fileState.js:1-120](file://frontend/scripts/fileState.js#L1-L120)

**Section sources**
- [frontend/scripts/toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [frontend/scripts/fileState.js:1-176](file://frontend/scripts/fileState.js#L1-L176)

### Backend Communication via HTTP
The renderer communicates with the local Python backend using HTTP requests and Server-Sent Events. The default backend URL is `http://127.0.0.1:8765`, configured in preload.

Backend responsibilities include:
- Registering CORS middleware.
- Mounting conversion routers under `/api`.
- Exposing SSE progress endpoints.
- Handling job cancellation.
- Returning converted files for download.

```mermaid
sequenceDiagram
  participant UI as "Tool UI"
  participant Fetch as "HTTP Client"
  participant Backend as "FastAPI"
  participant SSE as "Progress Stream"
  participant Download as "Result Download"

  UI->>Fetch: "POST /api/.../convert"
  Fetch->>Backend: "Conversion request"
  Backend-->>Fetch: "Job ID"
  Fetch->>SSE: "GET /api/progress/{job_id}"
  SSE-->>Fetch: "EventStream: running, done, error"
  Fetch->>Download: "GET /api/download/{job_id}"
  Download-->>Fetch: "Converted file bytes"
  Fetch-->>UI: "Show result or error"
```

**Diagram sources**
- [electron/preload.js:160-170](file://electron/preload.js#L160-L170)
- [backend/main.py:120-199](file://backend/main.py#L120-L199)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [electron/preload.js:160-170](file://electron/preload.js#L160-L170)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### Native OS Integration Points
ToolCEO integrates with the operating system through the main process:

| Feature | Implementation |
|---|---|
| `.tceo` vault file association | Main process scans argv, handles second-instance and macOS `open-file`, and emits `vault-file-open` to the renderer |
| Renderer vault handling | `vaultFileHandler.js` navigates to Encrypt/Decrypt, reads the file via IPC, constructs a `File` object, and hands it to the encrypt tool |
| File saving | `save-to-downloads` and `save-file-dialog` IPC channels |
| Directory selection | `select-directory-dialog` IPC channel |
| External links and files | `shell:openExternal` and `shell:openPath` |
| Explorer integration | `shell:showItemInFolder` |
| File icons | `shell:getFileIcon` |
| Mobile transfer helpers | QR code generation, network IP retrieval, firewall access request |

```mermaid
sequenceDiagram
  participant OS as "Operating System"
  participant Main as "Main Process"
  participant Preload as "Preload Bridge"
  participant Handler as "Vault File Handler"
  participant Encrypt as "Encrypt Tool"

  OS->>Main: ".tceo file opened"
  Main->>Preload: "Emit 'vault-file-open'"
  Preload-->>Handler: "filePath callback"
  Handler->>Handler: "Navigate to Documents → PDF Tools → Encrypt"
  Handler->>Preload: "readLocalFile(filePath)"
  Preload->>Main: "IPC 'read-local-file'"
  Main-->>Preload: "File buffer and metadata"
  Preload-->>Handler: "Buffer"
  Handler->>Encrypt: "handleEncryptFilePicked(file)"
```

**Diagram sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [frontend/scripts/vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)
- [electron/preload.js:1-80](file://electron/preload.js#L1-L80)

**Section sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [frontend/scripts/vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)

### Drag-and-Drop and File Ingestion
The dropzone is the central ingestion point. It wires click-to-browse, drag-over highlighting, drag-leave reset, and drop handling. When files are dropped, it:
1. Determines the active tool.
2. Routes files to the matching tool handler imported from `frontend/tools`.
3. Updates active tool state and background job state.
4. Captures drop-zone snapshots for later restoration.
5. Integrates with mobile job mirroring and notification banners.

```mermaid
flowchart TD
  Drop["Files Dropped"] --> Guard{"Active Tool Available?"}
  Guard -->|No| Warning["Show no-tool warning"]
  Guard -->|Yes| Resolve["Resolve Target Tool Handler"]
  Resolve --> Validate["Validate Files For Tool"]
  Validate --> UpdateState["Update fileState and toolstate"]
  UpdateState --> Submit["Submit Conversion Or Prepare Tool UI"]
  Submit --> Track["Track Background Job And Progress"]
```

**Diagram sources**
- [frontend/scripts/dropzone.js:1-80](file://frontend/scripts/dropzone.js#L1-L80)
- [frontend/scripts/fileState.js:1-120](file://frontend/scripts/fileState.js#L1-L120)
- [frontend/scripts/toolstate.js:1-120](file://frontend/scripts/toolstate.js#L1-L120)

**Section sources**
- [frontend/scripts/dropzone.js:1-120](file://frontend/scripts/dropzone.js#L1-L120)
- [frontend/scripts/fileState.js:1-176](file://frontend/scripts/fileState.js#L1-L176)

### Module Download and Installation
The module system lets users download heavy engines on demand. The renderer displays a list of modules, their unlockable conversions, sizes, and status badges. When a user triggers a missing engine, navigation redirects to the Modules page.

The workflow is two-phase:
1. **Download**: renderer calls `startModuleDownload`; main initiates download and emits progress, complete, error, and cancelled events.
2. **Install**: renderer calls `startModuleInstall`; main extracts and installs the module, emitting install progress, completion, error, and cancelled events.

```mermaid
sequenceDiagram
  participant UI as "Modules Page"
  participant DL as "moduleDownload.js"
  participant API as "electronAPI"
  participant Main as "Main Process"

  UI->>DL: "startModuleDownload(mod)"
  DL->>API: "startModuleDownload({moduleId, downloadUrl})"
  API->>Main: "IPC 'start-module-download'"
  Main-->>API: "Start download task"
  Main-->>DL: "onModuleDownloadProgress"
  Main-->>DL: "onModuleDownloadComplete"
  UI->>DL: "startModuleInstall(mod)"
  DL->>API: "startModuleInstall({moduleId})"
  API->>Main: "IPC 'start-module-install'"
  Main-->>DL: "onModuleInstallProgress"
  Main-->>DL: "onModuleInstallComplete"
```

**Diagram sources**
- [frontend/scripts/modules.js:1-120](file://frontend/scripts/modules.js#L1-L120)
- [frontend/scripts/moduleDownload.js:1-120](file://frontend/scripts/moduleDownload.js#L1-L120)
- [electron/preload.js:40-160](file://electron/preload.js#L40-L160)

**Section sources**
- [frontend/scripts/modules.js:1-200](file://frontend/scripts/modules.js#L1-L200)
- [frontend/scripts/moduleDownload.js:1-200](file://frontend/scripts/moduleDownload.js#L1-L200)
- [electron/preload.js:40-160](file://electron/preload.js#L40-L160)

## Dependency Analysis
The frontend has clear dependency direction:

```mermaid
graph LR
  Index["frontend/index.html"] --> MainScript["frontend/scripts/main.js"]
  MainScript --> Nav["navigation.js"]
  MainScript --> Drop["dropzone.js"]
  MainScript --> Vault["vaultFileHandler.js"]
  MainScript --> ModDl["moduleDownload.js"]
  Nav --> ToolState["toolstate.js"]
  Nav --> Categories["category renderers"]
  Drop --> ToolState
  Drop --> FileState["fileState.js"]
  ToolState --> MobileMirror["mobileJobMirror.js"]
  Vault --> Toolceos["toolceo IPC"]
  ModDl --> ElectronApi["electronAPI IPC"]
```

**Diagram sources**
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [frontend/scripts/navigation.js:1-60](file://frontend/scripts/navigation.js#L1-L60)
- [frontend/scripts/dropzone.js:1-40](file://frontend/scripts/dropzone.js#L1-L40)
- [frontend/scripts/vaultFileHandler.js:1-40](file://frontend/scripts/vaultFileHandler.js#L1-L40)
- [frontend/scripts/moduleDownload.js:1-40](file://frontend/scripts/moduleDownload.js#L1-L40)

### Coupling and Cohesion
- **High cohesion within tool panels**: each conversion target generally lives in its own file with its own CSS, making it easier to extend without affecting unrelated tools.
- **Moderate coupling in dropzone**: the dropzone imports many tool handlers, which makes it a central dispatcher but also a large aggregation point.
- **Low coupling between navigation and tool panels**: navigation only calls renderer functions and sets active tool state; tool panels manage their own UI.
- **Clear IPC boundary**: preload isolates renderer dependencies from Node modules.

### Potential Circular Dependencies
- Navigation imports category renderers, which may indirectly depend on navigation helpers like breadcrumb setters. The code mitigates this by providing thin local wrappers or by setting callbacks early.
- Module download and modules pages share state through `moduleDownload.js`, which is intentional and well-scoped.

**Section sources**
- [frontend/scripts/dropzone.js:1-80](file://frontend/scripts/dropzone.js#L1-L80)
- [frontend/scripts/navigation.js:1-120](file://frontend/scripts/navigation.js#L1-L120)
- [frontend/scripts/modules.js:1-120](file://frontend/scripts/modules.js#L1-L120)

## Performance Considerations
- **Splash screen minimum display time**: prevents the loading indicator from flashing too quickly during initialization.
- **Offline search index prewarming**: the search engine is initialized immediately after DOM load so typing feels responsive.
- **WAL mode SQLite**: the conversion history database uses write-ahead logging for better concurrent read performance.
- **Background job deduplication**: the renderer avoids duplicate progress bars by mapping jobs by ID and cleaning up old SSE connections.
- **Lazy tool panels**: most tool-specific JS files are imported at the top level for the dropzone dispatcher, but individual tool UIs are rendered only when needed.
- **SSE polling interval**: the backend streams progress every 0.25 seconds, balancing responsiveness with bandwidth usage.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common frontend issues and their architectural context:

| Symptom | Likely Cause | Recommended Check |
|---|---|---|
| Vault file does not open | Main process did not emit `vault-file-open`, or preload bridge unavailable | Verify Electron environment and IPC availability in preload |
| Conversion hangs after submit | Backend not running or SSE connection lost | Check `http://127.0.0.1:8765/health` and SSE endpoint |
| Module download paused | Network interruption or main process paused download | Inspect module download panel and resume operation |
| File state disappears after navigation | Tool state was consumed or cleared | Review `consumeToolFileState` and navigation behavior |
| Background job shows duplicate progress | Multiple SSE streams or stale job entries | Check `toolstate.js` job cleanup and SSE close behavior |
| Saved file appears in wrong location | Incorrect IPC save channel or missing conversion metadata | Use `save-to-downloads` or `save-file-dialog` with proper meta |

**Section sources**
- [frontend/scripts/vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)
- [frontend/scripts/moduleDownload.js:1-200](file://frontend/scripts/moduleDownload.js#L1-L200)
- [frontend/scripts/toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Conclusion
ToolCEO’s frontend architecture cleanly separates desktop integration, web UI rendering, and backend processing. The Electron main process owns native capabilities and persistent storage, the preload bridge enforces a minimal IPC contract, and the renderer focuses on navigation, modular tool panels, in-memory state, and HTTP/SSE communication with the local FastAPI backend. This design supports privacy by keeping conversions local, scalability by offloading heavy engines to on-demand modules, and maintainability by organizing tools into modular frontend packages.