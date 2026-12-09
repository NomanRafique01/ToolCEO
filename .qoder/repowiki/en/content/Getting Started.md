# Getting Started

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [package.json](file://package.json)
- [modules.json](file://modules.json)
- [backend/requirements.txt](file://backend/requirements.txt)
- [start.js](file://start.js)
- [backend/main.py](file://backend/main.py)
- [backend/main_backend.py](file://backend/main_backend.py)
- [electron/main.js](file://electron/main.js)
- [frontend/scripts/main.js](file://frontend/scripts/main.js)
- [scripts/build.js](file://scripts/build.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [What ToolCEO Is](#what-toolceo-is)
3. [Supported Platforms and System Requirements](#supported-platforms-and-system-requirements)
4. [Installation](#installation)
5. [First Launch and Module Initialization](#first-launch-and-module-initialization)
6. [Quick Start Examples](#quick-start-examples)
7. [Electron Frontend vs Python Backend](#electron-frontend-vs-python-backend)
8. [Common Installation Issues](#common-installation-issues)
9. [Next Steps](#next-steps)

## Introduction
ToolCEO is a desktop application that bundles 172 offline file conversion and manipulation tools for Windows. It is designed around privacy and local processing: conversions run on your machine, files are not uploaded to remote servers, and no account or internet connection is required after installation. The app includes an Electron-based desktop shell and a local Python FastAPI backend service that performs the actual conversions.

This guide explains what ToolCEO does, how to install it, what happens during first launch, and how to perform your first conversions quickly.

## What ToolCEO Is
ToolCEO provides a single desktop interface for document, image, eBook, and archive operations. Key characteristics include:
- 172 offline tools covering PDFs, Word, Excel, PowerPoint, text formats, OpenDocument, CSV, JPG, PNG, WebP, SVG, eBooks, and archives.
- Local processing only; source files and outputs stay on your workstation.
- Optional heavy engines such as Office conversion, OCR, Pandoc-based document compilation, Calibre-based eBook transformation, and media transcoding are downloaded on demand from within the app.
- Drag-and-drop file loading, clipboard paste, batch queues, background jobs, Server-Sent Events progress streaming, and persistent state across tool navigation.
- A dark native UI organized by tool family, with search, favourites, recent conversions, and mobile transfer via QR pairing over local Wi-Fi.

The project’s README also positions ToolCEO against online converters by emphasizing local execution, zero uploads, no accounts, no file-size limits imposed by a cloud provider, and free open-source distribution under the MIT license.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Supported Platforms and System Requirements
ToolCEO targets Windows x64. The repository badges identify Windows x64, Electron, FastAPI, and 172 offline tools. The installer package name indicates `ToolCEO.Setup.*.exe`, and the build configuration produces NSIS and AppX packages for Windows x64.

### Minimum and Recommended Requirements
| Component | Minimum | Recommended |
|---|---|---|
| Operating system | Windows 10 (x64) | Windows 11 (x64) |
| Processor | Intel Core i3 / AMD Ryzen 3 | Modern quad-core processor |
| Memory | 4 GB RAM | 8 GB RAM for large batches |
| Storage | 1 GB free | 3 GB free when all optional modules are installed |
| Network | Not required for normal operation | Not required; only needed to download optional modules |

The installer is approximately 206 MB and includes the full app with all 172 tools. Heavy engines may be downloaded later from the Modules panel.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)
- [package.json:1-108](file://package.json#L1-L108)

## Installation
There are two supported ways to use ToolCEO:
1. Install the pre-built Windows installer.
2. Build and run ToolCEO from source using Node.js and Python.

### Option A: Install the Standalone Installer
This is the recommended path for most users.

1. Go to the latest release page for ToolCEO.
2. Download `ToolCEO.Setup.3.0.0.exe`.
3. Run the installer.
4. Choose an installation directory if prompted.
5. Wait for the setup wizard to finish.
6. Launch ToolCEO from the Desktop shortcut or Start Menu entry created by the installer.

The installer creates both a Desktop shortcut and a Start Menu shortcut named `ToolCEO`. The packaged app uses the application identifier `com.nythris.toolceo` and builds NSIS and AppX targets for Windows x64.

```mermaid
flowchart TD
    User["User"] --> Download["Download ToolCEO Setup executable"]
    Download --> RunInstaller["Run installer"]
    RunInstaller --> CreateShortcuts["Create Desktop and Start Menu shortcuts"]
    CreateShortcuts --> LaunchApp["Launch ToolCEO"]
    LaunchApp --> FirstConversion["Perform first conversion"]
```

**Diagram sources**
- [package.json:1-108](file://package.json#L1-L108)
- [electron/main.js:1-120](file://electron/main.js#L1-L120)

### Option B: Build from Source
Use this option if you want to develop ToolCEO or run a development version.

#### Prerequisites
- Node.js 18.0 or later
- Python 3.10 or later
- npm and pip

#### Step-by-step setup
1. Clone the repository.
2. Install frontend dependencies with npm.
3. Create and activate a Python virtual environment inside the `backend` directory.
4. Install Python dependencies from `backend/requirements.txt`.
5. Return to the project root.
6. Start the application through the configured npm script.

The project defines `npm start` as `node start.js`. During development, `start.js` spawns Electron and sets `TOOLCEO_CLEAN_ON_START=1` before launching the renderer process.

The backend requires FastAPI, Uvicorn, PyMuPDF, Pillow, pikepdf, pdfplumber, pandas, openpyxl, lxml, beautifulsoup4, python-pptx, cryptography-related libraries, and other document and image processing packages listed in `backend/requirements.txt`.

```mermaid
flowchart TD
    Dev["Developer"] --> Clone["Clone repository"]
    Clone --> NpmInstall["Run npm install"]
    NpmInstall --> PythonVenv["Create Python virtual environment"]
    PythonVenv --> PipInstall["Install backend requirements"]
    PipInstall --> NpmStart["Run npm start"]
    NpmStart --> ElectronShell["Electron frontend shell starts"]
    NpmStart --> PythonBackend["Python FastAPI backend starts"]
    ElectronShell --> API["Calls local backend API"]
```

**Diagram sources**
- [package.json:1-108](file://package.json#L1-L108)
- [start.js:1-50](file://start.js#L1-L50)
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)

**Section sources**
- [README.md:120-200](file://README.md#L120-L200)
- [package.json:1-108](file://package.json#L1-L108)
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [start.js:1-50](file://start.js#L1-L50)

## First Launch and Module Initialization
When you launch ToolCEO, several initialization steps occur:

1. **Desktop shell starts.** The Electron main process runs, handles platform-specific tasks such as Windows shortcut management and `.tceo` file association, and creates the application window.
2. **Frontend bootstraps.** The frontend entry point initializes navigation, drop zone handling, quick convert, notifications, module download panel, favourites, history tracking, recent widget, header search, and search engine indexing.
3. **Local backend becomes available.** ToolCEO uses a local FastAPI service. The backend exposes health and conversion endpoints under `/api`.
4. **Modules may be requested.** When you open a tool that needs a heavy engine, ToolCEO can prompt you to download the matching module.

### Initial Configuration Options
The most important runtime setting is the backend port. By default, the backend listens on port `8765`, but this can be changed through the `TOOLCEO_PORT` environment variable. The host defaults to `0.0.0.0`, which can be overridden with `TOOLCEO_HOST`.

The backend registers CORS middleware allowing requests from any origin, credentials, methods, and headers. This is appropriate because the backend is intended for local use by the bundled Electron frontend.

### First Conversion Flow
A typical first conversion follows this sequence:

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Electron Frontend"
    participant Backend as "FastAPI Backend"
    
    User->>UI: "Open a conversion tool"
    UI->>Backend: "Check health endpoint"
    Backend-->>UI: "Status OK"
    User->>UI: "Select input file"
    UI->>Backend: "Send conversion request"
    Backend-->>UI: "Progress updates"
    Backend-->>UI: "Conversion result"
    UI-->>User: "Show output file"
```

**Diagram sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)

If a tool requires an optional module, the frontend shows the Modules panel and downloads the module only when needed. The available modules are declared in `modules.json`:
- Office Module
- OCR Module
- Document Module
- eBook Module
- Media Module

Each module has a status field and a download URL pointing to the ToolCEO modules releases.

```mermaid
flowchart TD
    OpenTool["Open tool requiring heavy engine"] --> CheckModule["Check whether module is installed"]
    CheckModule --> Installed{"Module already installed?"}
    Installed -->|Yes| Convert["Run conversion locally"]
    Installed -->|No| Prompt["Prompt user to download module"]
    Prompt --> Download["Download module ZIP"]
    Download --> Cache["Cache module locally"]
    Cache --> Convert
```

**Diagram sources**
- [modules.json:1-29](file://modules.json#L1-L29)

**Section sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [modules.json:1-29](file://modules.json#L1-L29)

## Quick Start Examples
Below are common workflows you can try immediately after installing ToolCEO.

### Example 1: Convert a PDF to Word
1. Launch ToolCEO.
2. Search for the PDF-to-Word conversion tool.
3. Drop your PDF into the tool or select it through the file picker.
4. Choose Word DOCX as the target format.
5. Start the conversion.
6. Open the output file from the results area.

This workflow uses the PDF conversion router exposed by the backend. If the required Office engine is not yet installed, ToolCEO will prompt you to download the Office module.

### Example 2: Compress an Image
1. Open the image compressor tool.
2. Drop one or more images.
3. Select a target format such as JPG, PNG, WebP, GIF, BMP, TIFF, or SVG.
4. Adjust quality settings if the tool exposes them.
5. Start compression.
6. Save the compressed output.

Image conversion routes are registered under the `/api/images` paths, including the image compressor and per-format converters.

### Example 3: Transfer Files from Mobile
1. Open the mobile transfer feature.
2. Display the QR code generated by ToolCEO.
3. Scan the QR code with your phone.
4. Send files from your phone to ToolCEO over local Wi-Fi.
5. Open the active desktop tool and receive the transferred files.

Mobile transfer relies on a local upload endpoint and a QR-based pairing flow. No internet upload is required; communication stays on your local network.

```mermaid
flowchart TD
    Start["Start ToolCEO"] --> PickTask["Pick a task"]
    PickTask --> PDFtoWord["Convert PDF to Word"]
    PickTask --> Compress["Compress image"]
    PickTask --> Mobile["Transfer from mobile"]
    PDFtoWord --> Result["Save converted document"]
    Compress --> Result
    Mobile --> Result
```

[No sources needed since this diagram shows conceptual workflow, not actual code structure]

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [README.md:1-120](file://README.md#L1-L120)

## Electron Frontend vs Python Backend
ToolCEO is split into two layers:

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend shell | Electron + HTML/CSS/JavaScript | Desktop window, navigation, drag-and-drop, search, favourites, history, module download UI, and tool panels |
| Backend service | Python FastAPI | File conversion engines, job execution, progress streaming, and local API endpoints |

### Electron Frontend Shell
The Electron main process manages the desktop application lifecycle. It handles:
- Single-instance locking.
- `.tceo` vault file association.
- Windows shortcut creation and removal.
- Platform-specific behavior.
- IPC between the renderer and the Electron process.

The frontend entry point initializes the dashboard, navigation, drop zones, quick convert, notifications, module download panel, favourites, history tracking, recent widget, and search. It also prepares the Fuse.js search index early so searching feels responsive.

### Python FastAPI Backend
The backend is a local HTTP service. Its responsibilities include:
- Registering routers for PDF tools, PDF conversions, documents, images, eBooks, archives, and mobile uploads.
- Running under Uvicorn.
- Exposing a health endpoint used by the desktop app.
- Streaming progress through Server-Sent Events.
- Handling Windows socket disconnection noise gracefully.

The backend imports many tool routers, including:
- PDF tools and PDF conversions.
- DOCX, PPTX, XLSX, TXT, ODT, and CSV converters.
- Image compressors and image format converters.
- Archive tools.
- eBook conversion.
- Mobile upload.

```mermaid
graph TB
    subgraph "Desktop App"
        Electron["Electron Main Process"]
        Renderer["Frontend UI"]
    end
    
    subgraph "Local Service"
        FastAPI["FastAPI Application"]
        Routers["Conversion Routers"]
        Engine["File Processing Engines"]
    end
    
    Electron --> Renderer
    Renderer --> FastAPI
    FastAPI --> Routers
    Routers --> Engine
```

**Diagram sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

**Section sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

## Common Installation Issues

### Missing Node.js or Python Dependencies
Symptoms:
- `npm install` fails.
- Backend startup raises import errors.
- Conversions fail because required Python libraries are missing.

Fixes:
- Ensure Node.js 18.0 or later is installed.
- Ensure Python 3.10 or later is installed.
- Activate the virtual environment before running the backend.
- Install dependencies from `backend/requirements.txt`.

### Firewall Blocking the Local Backend
Symptoms:
- The frontend cannot connect to the backend.
- The app reports that the backend is unavailable.
- The health check fails.

Explanation:
The backend listens on a configurable host and port. On Windows, firewalls or security software may block local services even when they bind to localhost.

Fixes:
- Allow ToolCEO or its bundled Python process through Windows Defender Firewall.
- If building from source, allow the Node.js and Python processes.
- Use the provided firewall helper script if available in the scripts directory.
- Confirm the backend is reachable on the expected port.

The repository includes a Windows script named `allow-firewall.bat`, indicating that firewall allowance is a known operational step.

### Antivirus False Positives
Symptoms:
- Antivirus quarantines the installer or a backend dependency.
- Windows SmartScreen or another security product blocks ToolCEO.
- The app appears to disappear after launching.

Explanation:
ToolCEO is open-source software, but automated antivirus scanners may flag compiled binaries, unpacked Python environments, or newly built Electron apps.

Fixes:
- Add ToolCEO to your antivirus exclusion list.
- Unblock the downloaded installer if Windows marks it as blocked.
- Reinstall after adding exclusions.
- Verify the release signature if your organization policy requires signed software.

### Port Already in Use
Symptoms:
- The backend fails to start.
- Another ToolCEO instance is still running.
- The app repeatedly prompts for a new port or refuses to launch.

Explanation:
The backend port defaults to `8765` and can be set via `TOOLCEO_PORT`. If an older ToolCEO backend remains active on the same port, the new instance may fail.

Fixes:
- Close existing ToolCEO instances.
- Change the port using the `TOOLCEO_PORT` environment variable.
- Restart the app.

### Building Fails Because of TEMP Directory Permissions
Symptoms:
- The build fails while creating NSIS artifacts.
- The error mentions a missing temporary file under `C:\Windows\TEMP`.

Explanation:
The build wrapper sets `TEMP` and `TMP` to the current user's `AppData\Local\Temp` directory on Windows to avoid permission issues with the system temp folder.

Fixes:
- Run the build from a user account with write access to `%LOCALAPPDATA%\Temp`.
- Do not run the build as an administrator unless required by your environment.
- Ensure the output directory is writable.

```mermaid
flowchart TD
    Issue["Installation or launch issue"] --> Category{"Category"}
    Category -->|Dependencies| FixDeps["Install Node.js, Python, and backend requirements"]
    Category -->|Firewall| FixFW["Allow ToolCEO through Windows Firewall"]
    Category -->|Antivirus| FixAV["Add ToolCEO to antivirus exclusions"]
    Category -->|Port Conflict| FixPort["Close old instance or change TOOLCEO_PORT"]
    Category -->|Build Temp Error| FixTemp["Use user-local TEMP directory"]
    FixDeps --> Resolved["Issue resolved"]
    FixFW --> Resolved
    FixAV --> Resolved
    FixPort --> Resolved
    FixTemp --> Resolved
```

**Diagram sources**
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [scripts/build.js:1-55](file://scripts/build.js#L1-L55)

**Section sources**
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [scripts/build.js:1-55](file://scripts/build.js#L1-L55)
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)

## Next Steps
After completing this guide, you should be able to:
- Install ToolCEO using the Windows installer.
- Build ToolCEO from source using Node.js and Python.
- Understand the first launch experience and module initialization.
- Perform common conversions such as PDF-to-Word, image compression, and mobile file transfer.
- Distinguish between the Electron frontend shell and the Python FastAPI backend.
- Troubleshoot common installation and startup problems.

For deeper exploration, review:
- The full tool catalog for documents, images, eBooks, and archives.
- The Modules panel for on-demand engine installation.
- The local API endpoints under `/api`.
- The development scripts for building NSIS and AppX packages.

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)
- [package.json:1-108](file://package.json#L1-L108)
- [modules.json:1-29](file://modules.json#L1-L29)