# Troubleshooting

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [package.json](file://package.json)
- [backend/requirements.txt](file://backend/requirements.txt)
- [start.js](file://start.js)
- [electron/main.js](file://electron/main.js)
- [electron/database.js](file://electron/database.js)
- [frontend/scripts/historyTracker.js](file://frontend/scripts/historyTracker.js)
- [backend/main_backend.py](file://backend/main_backend.py)
- [backend/main.py](file://backend/main.py)
- [backend/jobs.py](file://backend/jobs.py)
- [backend/job_executor.py](file://backend/job_executor.py)
- [backend/platform_tools.py](file://backend/platform_tools.py)
- [scripts/build_backend.js](file://scripts/build_backend.js)
- [scripts/allow-firewall.bat](file://scripts/allow-firewall.bat)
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
This document explains how to diagnose and resolve common ToolCEO issues. It covers installation problems, runtime conversion failures, memory and disk constraints, corrupted temporary files, Electron and Python backend errors, performance tuning for large or batch jobs, log locations, diagnostic collection, known limitations, Windows-specific driver and integration problems, escalation procedures, community resources, and backup/recovery for conversion history and user preferences.

ToolCEO is a 100% local desktop application for Windows that runs an embedded Electron shell and a local FastAPI backend. Processing is offline by default, with optional heavy modules such as Office, OCR, eBook, and Document engines installed on demand.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
The application has four main layers:

| Layer | Responsibility | Key files |
|---|---|---|
| Electron shell | Desktop window, file association, module installer, IPC bridge, SQLite history database | `electron/main.js`, `electron/database.js` |
| Frontend UI | Dashboard, tools, drag-and-drop, progress, mobile transfer UI | `frontend/scripts/*.js`, `frontend/tools/**/*.js` |
| Python backend | Local FastAPI server, routers, job registry, converters | `backend/main.py`, `backend/main_backend.py`, `backend/jobs.py`, `backend/job_executor.py` |
| Build and platform helpers | Backend packaging, external binary discovery, firewall helper | `scripts/build_backend.js`, `backend/platform_tools.py`, `scripts/allow-firewall.bat` |

```mermaid
graph TB
    User["User"]
    UI["Frontend UI<br/>HTML + JavaScript"]
    Electron["Electron Shell<br/>main.js + database.js"]
    Backend["Python FastAPI Backend<br/>main.py + routers"]
    Jobs["Job Registry<br/>jobs.py + job_executor.py"]
    DB["SQLite History DB<br/>toolceo_history.db"]
    Modules["Optional Engines<br/>Office / OCR / eBook / Document"]
    ExternalTools["External Tools<br/>Ghostscript / Tesseract / LibreOffice / Pandoc"]

    User --> UI
    UI --> Electron
    Electron --> Backend
    Backend --> Jobs
    Jobs --> ExternalTools
    Electron --> DB
    Electron --> Modules
```

**Diagram sources**
- [electron/main.js:1-100](file://electron/main.js#L1-L100)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

**Section sources**
- [README.md:120-279](file://README.md#L120-L279)
- [package.json:1-108](file://package.json#L1-L108)

## Core Components
- **Electron main process**: Starts the app, manages single-instance behavior, handles `.tceo` vault files, launches or connects to the backend, installs optional modules, records conversion history, and provides system dialogs.
- **SQLite history database**: Stores successful and failed conversions under the Electron user data directory using WAL mode for concurrency safety.
- **FastAPI backend**: Exposes `/api/*` routes for every tool, registers CORS middleware, includes SSE progress endpoints, and exposes `/health`.
- **Job system**: In-memory job registry with state transitions, cancellation support, smooth progress updates, and a thread-pool executor for long-running operations.
- **Platform tools**: Discovers required external binaries and returns install guidance when missing.
- **Build scripts**: Package the Python backend with PyInstaller and create a standalone executable.

**Section sources**
- [electron/main.js:1-200](file://electron/main.js#L1-L200)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [scripts/build_backend.js:1-94](file://scripts/build_backend.js#L1-L94)

## Architecture Overview
The normal request path is:

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Frontend UI"
    participant Electron as "Electron main.js"
    participant Backend as "FastAPI Backend"
    participant Jobs as "Job Registry"
    participant Engine as "Converter Engine"
    participant Disk as "Disk / Temp Space"

    User->>UI: Select file and tool
    UI->>Electron: Request conversion via IPC
    Electron->>Backend: HTTP POST /api/{tool}/convert
    Backend->>Jobs: Create job and set running
    Jobs->>Engine: Run converter
    Engine->>Disk: Read input and write output/temp files
    Engine-->>Jobs: Progress updates
    Jobs-->>Backend: Job snapshot
    Backend-->>Electron: Final result or error
    Electron->>Electron: Record conversion history
    Electron-->>UI: Show success or failure
```

**Diagram sources**
- [electron/main.js:780-960](file://electron/main.js#L780-L960)
- [backend/main.py:100-199](file://backend/main.py#L100-L199)
- [backend/jobs.py:60-180](file://backend/jobs.py#L60-L180)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### Installation and Startup Issues
Common symptoms include:
- App opens but shows no tools.
- Conversion buttons do nothing.
- Heavy tools show “module not installed.”
- Backend fails to start.
- Mobile transfer QR page does not connect.

#### Missing Python or Backend Dependencies
The backend requires Python dependencies listed in the requirements file. If the packaged backend cannot import them, conversion will fail early.

Resolution steps:
1. Verify Python availability if building from source.
2. Rebuild the backend with the build script.
3. Inspect console output for dependency installation failures.

Key diagnostics:
- The build script creates or uses a Python virtual environment and installs `backend/requirements.txt` plus PyInstaller.
- The backend entry point sets up paths and starts Uvicorn on a configurable port.

**Section sources**
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [scripts/build_backend.js:1-94](file://scripts/build_backend.js#L1-L94)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

#### Antivirus False Positives
Because ToolCEO spawns native processes and may extract archives containing executables, antivirus software can block:
- Module extraction.
- Backend execution.
- External tool calls.

Recommended actions:
- Add ToolCEO’s installation directory to your antivirus exclusions.
- Allow extraction of module archives.
- Do not disable security software permanently; use targeted exclusions.
- Reinstall modules after allowing the software.

No direct code reference is needed because this section addresses general security software behavior around the module extraction and backend execution paths implemented in the Electron shell and build pipeline.

#### Firewall Blocking
Mobile transfer requires inbound TCP access on port 8765. On Windows, the included helper script configures firewall rules for the packaged executable and development Python interpreters.

Resolution steps:
1. Run the firewall helper as Administrator.
2. Confirm rules are added for ToolCEO and port 8765.
3. If using a custom installation path, verify the rule points to the correct executable.
4. Test connection again from the mobile device.

**Section sources**
- [scripts/allow-firewall.bat:1-37](file://scripts/allow-firewall.bat#L1-L37)

#### Insufficient Permissions
The Electron main process performs:
- File association registration.
- SQLite database writes.
- Module downloads and extraction.
- System dialog operations.

Symptoms:
- Cannot register `.tceo` file associations.
- History database write warnings.
- Module download or extraction failures.
- Save dialog fails even though the selected folder appears writable.

Resolution steps:
- Run ToolCEO once with elevated privileges during installation or first launch if the installer requests it.
- Ensure the installation directory and user data directory are writable.
- Avoid installing ToolCEO into protected locations such as `C:\Program Files` unless you consistently run with administrative rights.
- Clear or repair the history database if permissions changed mid-use.

**Section sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)

### Runtime Errors

#### Conversion Failures
Typical causes:
- Missing required module (Office, OCR, eBook, Document).
- Missing external binary such as Ghostscript, Tesseract, LibreOffice, or Pandoc.
- Corrupted input file.
- Password-protected PDFs without a supplied password.
- Unsupported format for the selected tool.

Diagnostic flow:

```mermaid
flowchart TD
    Start["Conversion requested"] --> CheckModule["Required module installed?"]
    CheckModule -->|No| InstallModule["Install module from Modules panel"]
    CheckModule -->|Yes| CheckBinary["Required external binary available?"]
    CheckBinary -->|No| InstallHint["Follow platform install hint"]
    CheckBinary -->|Yes| ValidateInput["Validate input file"]
    ValidateInput -->|Invalid| InputError["Report invalid input"]
    ValidateInput -->|Valid| Execute["Run converter engine"]
    Execute --> Success{"Conversion succeeded?"}
    Success -->|No| ErrorResult["Return backend error message"]
    Success -->|Yes| SaveOutput["Save output and record history"]
```

**Diagram sources**
- [backend/platform_tools.py:120-200](file://backend/platform_tools.py#L120-L200)
- [backend/jobs.py:140-200](file://backend/jobs.py#L140-L200)
- [electron/main.js:1980-2100](file://electron/main.js#L1980-L2100)

Resolution steps:
1. Open the Modules panel and install the missing module.
2. If the module is installed but still fails, check whether the external binary is required.
3. Follow the platform-specific install hint.
4. Try converting a smaller or different sample file to isolate corruption.
5. For encrypted PDFs, confirm that a password is supported by the tool and supply it where applicable.

**Section sources**
- [backend/platform_tools.py:120-200](file://backend/platform_tools.py#L120-L200)
- [backend/jobs.py:60-180](file://backend/jobs.py#L60-L180)

#### Memory Exhaustion
Symptoms:
- Long-running conversions freeze or terminate unexpectedly.
- Large image-to-PDF or PDF-to-images batches stop partway.
- Electron reports high memory usage.
- Backend worker threads appear busy but progress stalls.

Causes:
- Very large images or multi-page PDFs processed in memory.
- Too many concurrent jobs.
- Batch queues holding results in memory.

Mitigations:
- Reduce batch size.
- Use the smart compressor or lower-quality targets for large images.
- Set `TOOLCEO_MAX_PARALLEL_JOBS` to limit concurrency.
- Close other memory-intensive applications.
- Restart ToolCEO to clear in-memory jobs.

Important detail: the job executor uses a thread pool sized between 4 and 8 workers based on CPU count, with an optional environment variable override.

**Section sources**
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:1-60](file://backend/jobs.py#L1-L60)

#### Disk Space Issues
Symptoms:
- Module download stops mid-extraction.
- Output files are incomplete.
- Temporary extraction folders remain after failures.
- Save dialog succeeds but final output is missing.

Causes:
- Insufficient free space for input, temporary files, and output.
- Leftover partial archives from interrupted module downloads.
- Full temp directories.

Resolution steps:
1. Free at least several gigabytes for large conversions and full module installations.
2. Delete incomplete module archives in the ToolCEO modules directory.
3. Clear temporary files created by the app.
4. Retry the operation.
5. If module verification fails after extraction, reinstall the module.

Relevant implementation notes:
- The Electron shell extracts modules using 7-Zip, native tar, PowerShell fallback, or AdmZip worker fallback.
- Extraction failures produce specific errors for each engine.
- Verification retries up to five times before failing.

**Section sources**
- [electron/main.js:1550-1810](file://electron/main.js#L1550-L1810)

#### Corrupted Temporary Files
Symptoms:
- Module archive cannot be extracted.
- Partial `.zip` or `.tar` files remain.
- Module status shows installed but executables are missing.
- Repeated extraction attempts fail.

Resolution steps:
1. Stop ToolCEO.
2. Remove the corrupted module archive.
3. Reopen ToolCEO and reinstall the module.
4. If reconciliation detects a new build or install, allow the app to reset module states.
5. If manual cleanup is required, delete only the affected module’s cache and let ToolCEO redownload it.

**Section sources**
- [electron/main.js:1370-1460](file://electron/main.js#L1370-L1460)
- [electron/main.js:1799-1810](file://electron/main.js#L1799-L1810)

### Interpreting Error Messages

#### Electron and Main Process Errors
Look for logs prefixed with `[backend]`, `[database]`, `[ToolCEO]`, `[extract]`, and `[main]`.

Common meanings:
- `[backend] failed to start`: Backend process could not launch or exited immediately.
- `[database] Failed to initialize history DB`: SQLite database is locked, unreadable, or corrupt.
- `[ToolCEO] Failed to check/reconcile clean install state`: Module metadata could not be read or written.
- `[extract] ... extraction failed`: Downloaded archive was incomplete, corrupted, or unsupported.
- `[main] openExternal failed` or `showItemInFolder failed`: Explorer integration issue, usually due to permissions.

Where they come from:
- Backend spawn and health checks.
- Database initialization and cleanup.
- Module download, extraction, and verification.
- File dialog and history recording.

**Section sources**
- [electron/main.js:780-960](file://electron/main.js#L780-L960)
- [electron/main.js:1890-1920](file://electron/main.js#L1890-L1920)
- [electron/main.js:2070-2090](file://electron/main.js#L2070-L2090)

#### Python Backend Errors
Backend logs appear in the Electron console when launched from the app, and also in the developer console when running in development mode.

Common meanings:
- Import errors: Python dependencies are missing or incompatible.
- Route not found: Wrong API path or backend is not running.
- ConnectionResetError or WinError 10054: Client disconnected during SSE streaming; these are generally benign and suppressed.
- `RuntimeError` from platform tools: Required external binary is missing.

Where they come from:
- FastAPI startup and route registration.
- Uvicorn server configuration.
- Platform binary discovery.

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [backend/platform_tools.py:120-200](file://backend/platform_tools.py#L120-L200)

### Diagnostic Information Gathering
Collect these items before reporting an issue:

| Item | Location or Method | Purpose |
|---|---|---|
| ToolCEO version | Release information or package metadata | Reproduce against exact version |
| Electron console | Developer tools or terminal output | Capture frontend and IPC errors |
| Backend logs | Electron console or backend terminal | Capture Python/FastAPI errors |
| Conversion history | SQLite database file | Review recent successes/failures |
| Module status | Modules panel and `modules.json` | Identify missing or broken modules |
| Disk space | System storage settings | Rule out capacity limits |
| Memory usage | Task Manager or equivalent | Identify resource exhaustion |
| Firewall rules | Windows Defender Firewall advanced settings | Verify inbound port 8765 |
| Antivirus quarantine log | Security software dashboard | Identify false positives |

History database location:
- Electron user data directory under `toolceo_history.db`.
- Uses WAL mode (`toolceo_history.db-wal`, `toolceo_history.db-shm`).

Database schema highlights:
- Conversion records include original filename, input/output formats, output path, file size, category, timestamp, status, and optional error message.

**Section sources**
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [frontend/scripts/historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)

### Performance Optimization Techniques

#### Large File Processing
Recommendations:
- Split very large PDFs before processing.
- Convert images in smaller batches.
- Choose appropriate output quality.
- Avoid keeping multiple large jobs active simultaneously.
- Ensure sufficient RAM and fast local storage.

Rationale:
- Many converters operate in memory and may hold intermediate representations while writing output.
- Background job monitoring keeps progress alive but does not reduce memory pressure.

**Section sources**
- [backend/jobs.py:20-60](file://backend/jobs.py#L20-L60)

#### Batch Job Queuing
Recommendations:
- Limit parallel jobs with `TOOLCEO_MAX_PARALLEL_JOBS`.
- Prefer sequential queues for extremely large files.
- Use built-in batch features rather than opening many tool windows.
- Monitor Task Manager for CPU, memory, and disk activity.

Implementation details:
- Default worker pool is bounded by CPU count and capped between 4 and 8 workers.
- Jobs have states: pending, running, done, error.
- Cancellation sets a cancel event and marks the job as cancelled.

**Section sources**
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:60-180](file://backend/jobs.py#L60-L180)

#### Resource Management
Recommendations:
- Close unused tools and tabs.
- Avoid dragging hundreds of files into one conversion queue.
- Restart ToolCEO after long sessions.
- Keep the operating system updated.
- Disable unnecessary background applications during large conversions.

No direct code analysis is required here because this section provides operational guidance aligned with the in-memory job model and filesystem-based processing used by the app.

### Known Limitations and Workarounds

| Limitation | Symptom | Workaround |
|---|---|---|
| Some formats require optional modules | Tool asks to install Office, OCR, eBook, or Document module | Install the module from the Modules panel |
| External binaries missing | Conversion fails with a missing tool hint | Install Ghostscript, Tesseract, LibreOffice, or Pandoc as indicated |
| Encrypted PDFs | Conversion refuses to proceed without credentials | Supply the correct password where supported |
| Very large files | Slow progress, memory spikes, or crashes | Reduce batch size, split files, lower quality |
| Network-dependent modules | Offline environments cannot download modules | Pre-download modules on a connected machine and copy them into ToolCEO’s modules directory if supported by your distribution method |
| Mobile transfer blocked | QR pairing works but upload fails | Configure Windows Firewall for port 8765 |
| Old backend reuse | New UI talks to an older backend | Health check avoids reusing incompatible backends |

**Section sources**
- [backend/platform_tools.py:120-200](file://backend/platform_tools.py#L120-L200)
- [backend/main.py:150-199](file://backend/main.py#L150-L199)

### Platform-Specific Issues

#### Windows Driver and Integration Problems
Symptoms:
- `.tceo` vault files do not open automatically.
- File icons are missing.
- Start Menu or Desktop shortcuts are missing.
- Console windows flash during background tasks.
- Explorer integration fails.

Resolutions:
- Re-run ToolCEO installation to restore shortcuts and file associations.
- Allow the app to register file associations.
- Check antivirus or endpoint security software blocking shortcut creation.
- Ensure Windows Script Host is enabled because shortcut creation uses a generated VBS script executed through `cscript`.
- Verify that Explorer can open external links and folders.

Background process hiding:
- ToolCEO patches subprocess spawning on Windows to avoid console windows.
- This applies globally to child processes started by the Python backend and its engines.

**Section sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [backend/platform_tools.py:1-120](file://backend/platform_tools.py#L1-L120)

#### Development vs Packaged Behavior
Development mode:
- `start.js` launches Electron directly.
- Sets `TOOLCEO_CLEAN_ON_START=1`.
- Inherits standard IO so console output is visible.

Packaged mode:
- Electron launches the bundled backend executable.
- Backend listens on a configurable host and port.
- Module assets are copied into extra resources.

**Section sources**
- [start.js:1-50](file://start.js#L1-L50)
- [package.json:1-108](file://package.json#L1-L108)
- [backend/main_backend.py:40-68](file://backend/main_backend.py#L40-L68)

### Step-by-Step Resolution Guides

#### Problem: Backend Does Not Start
1. Check whether another ToolCEO instance is already running.
2. Look for `[backend] failed to start` in the Electron console.
3. Verify port 8765 is available.
4. If developing, ensure Python and `backend/requirements.txt` are installed.
5. Rebuild the backend with `scripts/build_backend.js`.
6. Restart ToolCEO.

**Section sources**
- [electron/main.js:780-960](file://electron/main.js#L780-L960)
- [scripts/build_backend.js:1-94](file://scripts/build_backend.js#L1-L94)
- [backend/main_backend.py:40-68](file://backend/main_backend.py#L40-L68)

#### Problem: Module Installation Fails
1. Confirm internet connectivity during initial module download.
2. Check antivirus quarantine for downloaded archives.
3. Verify free disk space.
4. Delete the incomplete module cache.
5. Reinstall the module.
6. If verification fails repeatedly, reinstall ToolCEO or restore modules from a known-good installation.

**Section sources**
- [electron/main.js:1550-1810](file://electron/main.js#L1550-L1810)

#### Problem: Conversion Succeeds But History Is Missing
1. Check `[database] Failed to initialize history DB` messages.
2. Confirm the Electron user data directory is writable.
3. If the database is locked, close all ToolCEO instances.
4. Back up `toolceo_history.db`, then clear or recreate it.
5. Verify that successful conversions are recorded afterward.

**Section sources**
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [electron/main.js:2070-2090](file://electron/main.js#L2070-L2090)

#### Problem: Mobile Transfer Cannot Connect
1. Confirm both devices are on the same local network.
2. Run `scripts/allow-firewall.bat` as Administrator.
3. Verify inbound TCP rule for port 8765.
4. Confirm the firewall rule points to the correct ToolCEO executable.
5. Retry pairing from the mobile interface.

**Section sources**
- [scripts/allow-firewall.bat:1-37](file://scripts/allow-firewall.bat#L1-L37)

#### Problem: High Memory Usage During Batches
1. Reduce concurrent jobs using `TOOLCEO_MAX_PARALLEL_JOBS`.
2. Lower batch sizes.
3. Use lossy image formats or lower quality when acceptable.
4. Close other memory-heavy applications.
5. Restart ToolCEO to clear in-memory jobs.

**Section sources**
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

### Escalation Procedures
Escalate to support or open an issue when:
- The backend repeatedly crashes on startup.
- Module extraction fails across multiple attempts and clean reinstalls.
- The history database remains corrupt after deletion.
- A conversion fails only with specific proprietary or unusual files.
- External binaries are correctly installed but still not detected.
- Firewall and antivirus exclusions do not resolve mobile transfer failures.

Include in escalation reports:
- ToolCEO version.
- Operating system version.
- Steps to reproduce.
- Electron console logs.
- Backend logs.
- Conversion history export or database contents.
- Module list and versions.
- Antivirus and firewall configuration summaries.
- Sample input file or description of the problematic file.

[No sources needed since this section summarizes escalation policy without analyzing specific files]

### Community Support Resources
- Latest releases and changelog: GitHub releases page.
- Source code and issues: ToolCEO repository.
- Installation and feature documentation: README.
- Development setup and project structure: README development section.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

### Backup and Recovery

#### Conversion History Backup
The conversion history is stored in a SQLite database under the Electron user data directory.

Backup procedure:
1. Close ToolCEO completely.
2. Locate the user data directory using Electron’s user data path.
3. Copy `toolceo_history.db`, `toolceo_history.db-wal`, and `toolceo_history.db-shm`.
4. Store the backup outside the default user data directory.

Recovery procedure:
1. Close ToolCEO.
2. Replace the current database files with the backed-up copies.
3. Start ToolCEO and verify recent conversions appear.

Safe recovery when the database is corrupt:
1. Rename or move the existing database files instead of deleting them immediately.
2. Start ToolCEO to create a fresh database.
3. If needed, compare the old and new databases.

**Section sources**
- [electron/database.js:1-172](file://electron/database.js#L1-L172)

#### User Preferences and State
User state is primarily managed by the Electron main process and frontend scripts. Important areas include:
- Active tool state.
- Recent conversions.
- Favorites and search index.
- Module download status.

Recovery options:
- Reset module status through the Modules panel or rebuild backend modules.
- Clear conversion history if the database is unreliable.
- Reinstall ToolCEO to restore default integration behavior.
- Preserve backups of important files before clearing caches.

**Section sources**
- [electron/main.js:1370-1460](file://electron/main.js#L1370-L1460)
- [frontend/scripts/historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)

## Dependency Analysis

```mermaid
graph LR
    ElectronMain["electron/main.js"]
    Database["electron/database.js"]
    BackendMain["backend/main.py"]
    BackendLauncher["backend/main_backend.py"]
    Jobs["backend/jobs.py"]
    Executor["backend/job_executor.py"]
    Requirements["backend/requirements.txt"]
    BuildScript["scripts/build_backend.js"]

    ElectronMain --> BackendLauncher
    BackendLauncher --> BackendMain
    BackendMain --> Jobs
    Jobs --> Executor
    BuildScript --> Requirements
    ElectronMain --> Database
```

**Diagram sources**
- [electron/main.js:780-960](file://electron/main.js#L780-L960)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [scripts/build_backend.js:1-94](file://scripts/build_backend.js#L1-L94)

**Section sources**
- [package.json:1-108](file://package.json#L1-L108)
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)

## Performance Considerations
- Use the smallest necessary output format and quality.
- Avoid loading thousands of files into one queue.
- Limit parallel jobs for memory-constrained systems.
- Prefer SSD storage for large temporary and output files.
- Keep external tools updated for better performance.
- Restart the app periodically to release in-memory job state.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

| Category | Symptom | Likely Cause | Resolution |
|---|---|---|---|
| Installation | No tools load | Missing or uninitialized modules | Install required modules from the Modules panel |
| Installation | Backend fails | Missing Python dependencies | Rebuild backend and install `backend/requirements.txt` |
| Installation | Mobile transfer fails | Firewall blocks port 8765 | Run firewall helper as Administrator |
| Runtime | Conversion fails | Missing external binary | Install Ghostscript, Tesseract, LibreOffice, or Pandoc |
| Runtime | Large batch freezes | Memory or CPU exhaustion | Reduce batch size and parallelism |
| Runtime | Partial outputs | Disk space or corrupted temp files | Free space, delete partial archives, retry |
| Diagnostics | History missing | SQLite database inaccessible | Check permissions, recover or recreate database |
| Platform | Console windows appear | Subprocess spawning issue | ToolCEO patches subprocess on Windows; verify security software is not overriding behavior |
| Platform | File association broken | Shortcut or association registration failed | Reinstall or repair ToolCEO integration |

**Section sources**
- [backend/platform_tools.py:120-200](file://backend/platform_tools.py#L120-L200)
- [scripts/allow-firewall.bat:1-37](file://scripts/allow-firewall.bat#L1-L37)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [electron/main.js:1550-1810](file://electron/main.js#L1550-L1810)

## Conclusion
Most ToolCEO issues fall into three categories: missing dependencies, insufficient resources, and platform integration. The fastest diagnosis path is to check module installation, backend logs, disk and memory availability, and Windows firewall rules. For persistent problems, collect console logs, conversion history, and module status, then escalate with reproducible steps. Always keep backups of conversion history and important files before performing destructive repairs.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Quick Checklist
- [ ] ToolCEO installed from official releases.
- [ ] All required modules installed.
- [ ] External binaries installed where required.
- [ ] Sufficient disk space for inputs, outputs, and modules.
- [ ] Sufficient RAM for batch size.
- [ ] Firewall allows inbound TCP port 8765.
- [ ] Antivirus exclusions configured for ToolCEO.
- [ ] Electron console and backend logs collected.
- [ ] Conversion history backed up if troubleshooting database issues.

[No sources needed since this section lists general checklist items]