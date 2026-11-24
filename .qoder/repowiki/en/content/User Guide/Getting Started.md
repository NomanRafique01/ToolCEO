# Getting Started

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [package.json](file://package.json)
- [modules.json](file://modules.json)
- [start.js](file://start.js)
- [electron/main.js](file://electron/main.js)
- [backend/main.py](file://backend/main.py)
- [backend/main_backend.py](file://backend/main_backend.py)
- [frontend/index.html](file://frontend/index.html)
- [frontend/scripts/allTools.js](file://frontend/scripts/allTools.js)
- [frontend/scripts/navigation.js](file://frontend/scripts/navigation.js)
- [frontend/scripts/modules.js](file://frontend/scripts/modules.js)
- [frontend/scripts/moduleDownload.js](file://frontend/scripts/moduleDownload.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [System Requirements](#system-requirements)
3. [Installation on Windows x64](#installation-on-windows-x64)
4. [First Launch and Initial Setup](#first-launch-and-initial-setup)
5. [What ToolCEO Is and How It Works](#what-toolceo-is-and-how-it-works)
6. [Basic Concepts: Tools, Categories, and Modules](#basic-concepts-tools-categories-and-modules)
7. [Quick Start: Your First Conversion](#quick-start-your-first-conversion)
8. [Common First-Run Issues and Solutions](#common-first-run-issues-and-solutions)
9. [Next Steps](#next-steps)

## Introduction
ToolCEO is an all-in-one offline file conversion toolkit for Windows. It provides 172 tools for documents, images, eBooks, and archives, running entirely on your computer without uploading files to the internet. You install once, open it, and convert locally.

At a high level:
- The **Electron desktop shell** shows the interface you see.
- A local **Python FastAPI backend** runs only on your machine and performs conversions.
- Heavy optional engines (Office, OCR, eBook, Document, Media) download automatically when you first need them.

This guide focuses on installing ToolCEO on Windows x64 and completing your first conversion quickly.

## System Requirements
| Component | Minimum | Recommended |
|---|---|---|
| Operating system | Windows 10 (x64) | Windows 11 (x64) |
| Processor | Intel Core i3 / AMD Ryzen 3 | Modern quad-core processor |
| Memory | 4 GB RAM | 8 GB RAM for large batches |
| Storage | 1 GB free | 3 GB free if you install all optional modules |
| Network | Not required after installation | Required only for initial module downloads |

The installer is approximately 206 MB and includes the full app. Optional heavy engines are downloaded on demand inside the application.

**Section sources**
- [README.md](file://README.md)

## Installation on Windows x64
### Step 1 — Download the Installer
Download the latest Windows installer from the official releases page. The installer filename follows the pattern `ToolCEO.Setup.*.exe`.

### Step 2 — Run the Installer
1. Locate the downloaded `ToolCEO.Setup.*.exe` file.
2. Double-click it to start the setup wizard.
3. Follow the prompts to choose an installation location.
4. Complete the installation.

The installer creates:
- A Start Menu entry.
- A desktop shortcut.
- An uninstaller.

### Step 3 — Launch ToolCEO
Open ToolCEO from the desktop shortcut or Start Menu. On first launch, the application starts its local processing service and prepares the user interface.

**Section sources**
- [README.md](file://README.md)
- [package.json:16-54](file://package.json#L16-L54)

## First Launch and Initial Setup
When you open ToolCEO for the first time:

1. **Application shell starts.**  
   The Electron-based desktop window opens with a dark native interface.

2. **Local backend initializes.**  
   A local FastAPI service starts on your machine. This service handles conversions and never sends your files over the internet.

3. **Dashboard loads.**  
   You see the main dashboard with navigation items such as Documents, Images, eBooks, Archives, Favourites, Recent, Modules, and About.

4. **Module status loads.**  
   The application checks which optional engines are installed. If you try to use a tool that requires a heavy engine, the app will prompt you to download that module.

5. **Optional modules download on demand.**  
   Heavy engines such as Office, OCR, Document, eBook, and Media are not required for every basic conversion. They install only when needed.

```mermaid
flowchart TD
    Start["User launches ToolCEO"] --> Shell["Electron desktop shell starts"]
    Shell --> Backend["Local Python backend starts"]
    Backend --> Dashboard["Dashboard UI loads"]
    Dashboard --> ModuleCheck["Load module status"]
    ModuleCheck --> BasicUse["Use built-in tools immediately"]
    ModuleCheck --> HeavyTool["Try a tool requiring a heavy engine"]
    HeavyTool --> Prompt["App asks to download the required module"]
    Prompt --> Download["Download module from the internet"]
    Download --> Install["Install module locally"]
    Install --> UseTool["Run the tool"]
```

**Diagram sources**
- [electron/main.js:1-200](file://electron/main.js#L1-L200)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [frontend/scripts/modules.js:1-200](file://frontend/scripts/modules.js#L1-L200)
- [frontend/scripts/moduleDownload.js:1-200](file://frontend/scripts/moduleDownload.js#L1-L200)

**Section sources**
- [package.json:1-14](file://package.json#L1-L14)
- [start.js:1-50](file://start.js#L1-L50)
- [electron/main.js:1-200](file://electron/main.js#L1-L200)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [frontend/index.html:1-60](file://frontend/index.html#L1-L60)

## What ToolCEO Is and How It Works
ToolCEO uses a hybrid architecture designed for privacy and performance:

- **Electron shell:** Provides the desktop window, menus, shortcuts, file handling, and browser-like interface.
- **Frontend UI:** Renders the dashboard, categories, tool panels, drag-and-drop zones, progress indicators, and navigation.
- **Local backend:** A Python FastAPI server running on your machine processes conversions.
- **Offline model:** Files stay on your computer. There are no uploads to remote servers for normal operation.
- **On-demand modules:** Large conversion engines are downloaded only when you first use a feature that needs them.

```mermaid
graph TB
    User["You"] --> Desktop["ToolCEO Desktop Window"]
    Desktop --> Electron["Electron Main Process"]
    Desktop --> Frontend["Frontend UI Scripts"]
    Electron --> LocalBackend["Local Python Backend"]
    Frontend --> LocalBackend
    LocalBackend --> Engines["Conversion Engines"]
    Engines --> Modules["Optional Modules<br/>Office, OCR, eBook, Document, Media"]
```

**Diagram sources**
- [package.json:1-14](file://package.json#L1-L14)
- [electron/main.js:1-200](file://electron/main.js#L1-L200)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [modules.json:1-29](file://modules.json#L1-L29)

**Section sources**
- [README.md](file://README.md)
- [package.json:1-14](file://package.json#L1-L14)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

## Basic Concepts: Tools, Categories, and Modules
### Tools
Each tool performs one specific task, such as converting PDFs to Word, compressing images, creating ZIP archives, or converting between eBook formats. Many tools are available immediately after installation.

### Categories
Tools are organized into four main categories:
- **Documents:** PDF tools, PDF conversions, Word, Excel, PowerPoint, text, OpenDocument, and CSV tools.
- **Images:** JPG, PNG, WebP, SVG, and image compression.
- **eBooks:** Conversions among PDF, EPUB, MOBI, AZW3, FB2, TXT, and RTF.
- **Archives:** Creating, extracting, splitting, merging, protecting, and converting archives.

### Modules
Some tools depend on heavy external engines. These are called modules:
- **Office:** Advanced DOC/DOCX, XLS/XLSX, PPT/PPTX conversion.
- **OCR:** Text recognition for scanned PDFs and images.
- **Document:** Pandoc-based Markdown, LaTeX, RTF, and EPUB compilation.
- **eBook:** Calibre-based eBook transformation.
- **Media:** Audio and video transcoding and advanced archive tools.

Modules download from the internet the first time you need them, then remain cached on your computer for offline use.

**Section sources**
- [README.md](file://README.md)
- [modules.json:1-29](file://modules.json#L1-L29)
- [frontend/scripts/allTools.js:1-200](file://frontend/scripts/allTools.js#L1-L200)
- [frontend/scripts/modules.js:1-200](file://frontend/scripts/modules.js#L1-L200)

## Quick Start: Your First Conversion
This tutorial walks through the simplest supported workflow: drop a file into ToolCEO, choose a conversion, and download the result.

### Prerequisites
- ToolCEO installed on Windows x64.
- A supported input file, such as a PDF, image, document, or archive.

### Steps
1. **Open ToolCEO.**  
   Launch the application from the desktop shortcut or Start Menu.

2. **Find a simple tool.**  
   From the dashboard, go to **All Tools** or select a category such as **Documents** or **Images**. Look for a straightforward conversion like:
   - PDF to Word
   - Image to PDF
   - JPG to PNG
   - ZIP creation or extraction

3. **Drop your file.**  
   Drag a file from File Explorer and drop it onto the active tool area. ToolCEO recognizes supported formats automatically.

4. **Choose the output format.**  
   Select the desired target format in the tool panel.

5. **Start the conversion.**  
   Click the conversion button. Progress updates appear in the queue or per-file progress area.

6. **Download the result.**  
   When the conversion finishes, use the provided download action to save the converted file to your preferred location.

If the selected tool requires a heavy module, ToolCEO will ask you to download that module before running the conversion.

```mermaid
sequenceDiagram
    participant User as "You"
    participant App as "ToolCEO Interface"
    participant Backend as "Local Backend"
    participant Engine as "Conversion Engine"

    User->>App: "Drag and drop a file"
    App->>App: "Detect file type and load tool"
    User->>App: "Select output format"
    User->>App: "Start conversion"
    App->>Backend: "Send conversion request"
    Backend->>Engine: "Process file locally"
    Engine-->>Backend: "Return converted file"
    Backend-->>App: "Report completion"
    App-->>User: "Show download option"
```

**Diagram sources**
- [frontend/index.html:1-60](file://frontend/index.html#L1-L60)
- [frontend/scripts/navigation.js:1-200](file://frontend/scripts/navigation.js#L1-L200)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

**Section sources**
- [frontend/scripts/navigation.js:1-200](file://frontend/scripts/navigation.js#L1-L200)
- [frontend/scripts/allTools.js:1-200](file://frontend/scripts/allTools.js#L1-L200)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

## Common First-Run Issues and Solutions
| Issue | Likely Cause | Solution |
|---|---|---|
| The installer does nothing | Corrupted download or blocked execution | Re-download the installer from the official releases page and run it again. |
| No desktop or Start Menu shortcut | Installer did not complete shortcut creation | Reinstall ToolCEO or create a shortcut manually pointing to the installed executable. |
| Tool says a module is missing | The required heavy engine has not been downloaded yet | Open the **Modules** section and download the requested module. |
| Module download fails | No internet connection or network block | Connect to the internet, check firewall or antivirus settings, and retry. |
| Module download pauses | Temporary network interruption | Resume the download or restart the module download. |
| Conversion does not start | Missing module or unsupported file type | Install the required module or use a supported input format. |
| App feels slow on first use | Large module download or heavy conversion engine loading | Wait for the module to finish downloading and installing. |
| Local backend appears unavailable | Port conflict or previous backend process still running | Restart ToolCEO. Avoid opening multiple instances. |

Important notes:
- ToolCEO processes files locally. It does not upload your documents to the internet for normal conversions.
- Only optional module downloads require internet access.
- Once a module is installed, it stays cached on disk for offline use.

**Section sources**
- [README.md](file://README.md)
- [frontend/scripts/moduleDownload.js:1-200](file://frontend/scripts/moduleDownload.js#L1-L200)
- [modules.json:1-29](file://modules.json#L1-L29)

## Next Steps
After your first conversion:
- Explore **All Tools** to discover other conversions.
- Star frequently used tools in **Favourites**.
- Check **Recent** to return to past conversions.
- Visit **Modules** to install additional engines when needed.
- Try batch conversions by adding multiple files to supported tools.

ToolCEO is designed so you can keep working offline while gradually adding only the engines you actually use.

[No sources needed since this section summarizes next steps without analyzing specific files]