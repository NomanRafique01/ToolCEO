# Archive Protection

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archive_protect.js](file://frontend/tools/archives/archive_protect.js)
- [archive_protect.css](file://frontend/tools/archives/archive_protect.css)
- [archives.js](file://frontend/scripts/archives.js)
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
This document explains the archive protection features implemented in the project: adding passwords to archives, removing passwords from encrypted archives, and how these operations integrate with inspection, conversion, splitting, merging, and extraction. It covers the backend implementation using 7-Zip and WinRAR, the frontend user interface for password entry and confirmation, security considerations, and practical workflows.

The system does not implement cryptographic algorithms itself; it delegates encryption and decryption to external tools:
- 7-Zip is used for ZIP, 7Z, TAR-based formats, WIM, ISO (creation), and general archive inspection/processing.
- WinRAR is used for RAR archives when explicitly requested.

The application’s role is to orchestrate these tools safely, validate inputs, report progress, handle errors, and present a clear UI for protected vs unprotected archives.

## Project Structure
Archive protection spans three layers:

- Backend engine: Python module that calls 7-Zip or WinRAR through subprocesses, handles temporary directories, progress, cancellation, path traversal validation, and error mapping.
- Backend router: FastAPI routes exposing `/api/archives/protect` and `/api/archives/unlock`, plus inspection, extraction, conversion, splitting, and merging endpoints.
- Frontend tool: A dedicated archive protection panel that detects encryption state, collects passwords, validates strength and confirmation, shows visual badges, and drives background jobs via HTTP and Server-Sent Events.

```mermaid
graph TB
    User["User"]
    FE_Protect["Frontend Protect Panel<br/>archive_protect.js / archive_protect.css"]
    Router["FastAPI Router<br/>/archives/protect, /archives/unlock"]
    Engine["Archive Engine<br/>encrypt/decrypt/repack"]
    SevenZip["External 7-Zip Binary"]
    WinRar["External WinRAR Binary"]
    TempFS["Temporary Filesystem"]

    User --> FE_Protect
    FE_Protect --> Router
    Router --> Engine
    Engine --> SevenZip
    Engine --> WinRar
    Engine --> TempFS
```

**Diagram sources**
- [router.py:420-520](file://backend/tools/archives/router.py#L420-L520)
- [engine.py:1073-1312](file://backend/tools/archives/engine.py#L1073-L1312)
- [archive_protect.js:490-674](file://frontend/tools/archives/archive_protect.js#L490-L674)

**Section sources**
- [router.py:1-520](file://backend/tools/archives/router.py#L1-L520)
- [engine.py:1-1626](file://backend/tools/archives/engine.py#L1-L1626)
- [archive_protect.js:1-674](file://frontend/tools/archives/archive_protect.js#L1-L674)
- [archive_protect.css:1-545](file://frontend/tools/archives/archive_protect.css#L1-L545)
- [archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)

## Core Components

### Backend Archive Engine
The engine implements the actual protect and unlock logic by invoking 7-Zip and WinRAR:

- `inspect_archive`: Runs 7-Zip list mode to detect whether an archive is encrypted, what format it is, and basic metadata. If listing indicates encryption but fails due to a missing or wrong password, it returns `is_encrypted=True` and `needs_password=True`.
- `extract_archive`: Extracts archives with optional password support. Handles destination directory extraction, nested tar unwrapping, path traversal validation, single-file extraction, and multi-file repackaging into a clean ZIP.
- `protect_archive`: Adds AES-256 password protection:
  - Extracts the source archive without a password.
  - Re-packs into the target format with encryption:
    - ZIP: uses 7-Zip with `-mem=AES256`.
    - 7Z: uses 7-Zip with optional header encryption via `-mhe=on` or `-mhe=off`.
    - RAR: uses WinRAR with `-p` for data encryption and `-hp` for header encryption.
- `unlock_archive`: Removes a password by extracting with the provided password and re-packaging into the same format without encryption.

Key behaviors:
- Temporary directories are created per operation and cleaned up automatically.
- Path traversal checks prevent archives from writing outside the expected output directory.
- Cancellation is supported via a shared event object passed to subprocess runners.
- Error messages from 7-Zip are mapped to user-friendly exceptions for wrong passwords, unsupported archives, empty outputs, and missing dependencies.

**Section sources**
- [engine.py:200-547](file://backend/tools/archives/engine.py#L200-L547)
- [engine.py:1073-1312](file://backend/tools/archives/engine.py#L1073-L1312)

### Backend API Router
The router exposes REST endpoints for archive protection and related operations:

- `/archives/protect`: Accepts an archive file, password, output format, header encryption flag, and optional output filename. Starts a background job that calls `protect_archive`.
- `/archives/unlock`: Accepts an encrypted archive and its password, then starts a background job that calls `unlock_archive`.
- `/archives/extract/info`: Inspects archive metadata and encryption status without full extraction.
- `/archives/extract`, `/archives/convert/*`, `/archives/split`, `/archives/merge`: Related archive operations that interact with the same engine and job executor.

All protection-related endpoints return a `job_id` immediately and update progress through the shared job store and SSE infrastructure. Errors are stored as job errors or returned directly for synchronous inspection endpoints.

**Section sources**
- [router.py:1-520](file://backend/tools/archives/router.py#L1-L520)

### Frontend Protection Panel
The frontend provides a guided workflow:

- Detects whether the selected archive is already protected or unlocked by calling `/archives/extract/info`.
- Renders a settings panel with:
  - Mode tabs for protecting or unlocking.
  - Password input fields with visibility toggles.
  - Password confirmation for protect mode.
  - Optional header encryption toggle for 7Z.
  - Output filename customization.
  - Visual feedback such as “Already Password-Protected” or “Already Unlocked”.
- Validates required fields, matches confirm passwords, and sends requests to the backend.
- Shows progress via a progress ring and background job bar, and displays download results or errors.

Security-oriented UX choices:
- Passwords are sent only over the configured backend URL.
- The confirm-password step prevents accidental weak or mistyped credentials.
- Visual strength meter gives immediate feedback on password complexity.

**Section sources**
- [archive_protect.js:1-674](file://frontend/tools/archives/archive_protect.js#L1-L674)
- [archive_protect.css:1-545](file://frontend/tools/archives/archive_protect.css#L1-L545)

## Architecture Overview

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Protect Panel<br/>archive_protect.js"
    participant API as "FastAPI Router<br/>/archives/protect"
    participant Job as "Job Executor"
    participant Eng as "Engine<br/>protect_archive"
    participant SZ as "7-Zip"
    participant WR as "WinRAR"

    User->>FE: Select archive and enter password
    FE->>API: POST /archives/protect {file, password, format, encrypt_header}
    API->>Job: Submit protect job
    Job->>Eng: protect_archive(archive_bytes, password, format, encrypt_header)
    Eng->>SZ: Extract source archive (no password)
    Eng->>SZ: Repack with AES-256 (ZIP/7Z)
    alt RAR format
        Eng->>WR: Create RAR with data + header encryption
    end
    Eng-->>Job: Encrypted bytes + filename
    Job-->>API: Job done
    API-->>FE: Progress events and final result
    FE-->>User: Download protected archive
```

**Diagram sources**
- [archive_protect.js:520-674](file://frontend/tools/archives/archive_protect.js#L520-L674)
- [router.py:440-485](file://backend/tools/archives/router.py#L440-L485)
- [engine.py:1073-1222](file://backend/tools/archives/engine.py#L1073-L1222)

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Protect Panel<br/>archive_protect.js"
    participant API as "FastAPI Router<br/>/archives/unlock"
    participant Job as "Job Executor"
    participant Eng as "Engine<br/>unlock_archive"
    participant SZ as "7-Zip"

    User->>FE: Enter current archive password
    FE->>API: POST /archives/unlock {file, password}
    API->>Job: Submit unlock job
    Job->>Eng: unlock_archive(archive_bytes, password)
    Eng->>SZ: Extract encrypted archive with password
    Eng->>SZ: Repack into same format without password
    Eng-->>Job: Unencrypted bytes + filename
    Job-->>API: Job done
    API-->>FE: Progress events and final result
    FE-->>User: Download unlocked archive
```

**Diagram sources**
- [archive_protect.js:360-520](file://frontend/tools/archives/archive_protect.js#L360-L520)
- [router.py:487-515](file://backend/tools/archives/router.py#L487-L515)
- [engine.py:1223-1312](file://backend/tools/archives/engine.py#L1223-L1312)

## Detailed Component Analysis

### Encryption Algorithms Used by 7-Zip for Different Formats
The repository’s implementation relies on 7-Zip command-line flags rather than implementing cryptography in Python:

| Target Format | Encryption Implementation | Header Encryption Behavior | Notes |
|---|---|---|---|
| ZIP | 7-Zip with `-mem=AES256` | Controlled by archive-level encryption options | Data encryption uses AES-256 when this flag is applied. |
| 7Z | 7-Zip with `-p{password}` and optional `-mhe=on` | Explicit toggle available in the UI for 7Z | Header encryption hides filenames until the correct password is provided. |
| RAR | WinRAR with `-p{password}` and `-hp{password}` | Always enabled for RAR in this implementation | `-hp` encrypts both data and headers. |

Important distinction:
- The frontend comment mentions ZIP and 7Z using AES-256, which aligns with the engine’s use of `-mem=AES256` for ZIP and `-mhe` for 7Z header encryption.
- For RAR, header encryption is enforced by always passing `-hp`, ensuring file names and metadata are also protected.

**Section sources**
- [engine.py:1135-1222](file://backend/tools/archives/engine.py#L1135-L1222)
- [archive_protect.js:230-340](file://frontend/tools/archives/archive_protect.js#L230-L340)

### Password Strength Requirements
The frontend includes a simple strength calculator:

- Length checks at 6 and 10 characters.
- Mixed case detection.
- Digit presence.
- Special character presence.
- Three levels: Weak, Medium, Strong.

This is a client-side heuristic, not a cryptographic policy. The backend currently validates only that a password is present for protect/unlock operations.

Recommendations based on the code behavior:
- Prefer long passwords (10+ characters).
- Include uppercase, lowercase, digits, and special characters.
- Use unique passwords for each archive.
- Avoid common patterns because the backend does not enforce complexity rules.

**Section sources**
- [archive_protect.js:90-140](file://frontend/tools/archives/archive_protect.js#L90-L140)

### Security Best Practices
The backend implements several safety measures:

- Temporary directories isolate archive processing.
- Path traversal validation during extraction prevents writing outside the intended output directory.
- Subprocess execution avoids shell injection by passing arguments as lists.
- Cancellation support prevents long-running processes from hanging indefinitely.
- Wrong password and corrupted archive errors are normalized into user-friendly messages.

Best practices for users:
- Treat passwords as sensitive data; do not log them or share them insecurely.
- Remove passwords before sharing documents unless recipients need access.
- Use strong, unique passwords.
- Prefer 7Z with header encryption if hiding filenames is important.
- Prefer ZIP with AES-256 for broad compatibility.
- Keep 7-Zip and WinRAR updated to benefit from security improvements in those tools.

**Section sources**
- [engine.py:200-280](file://backend/tools/archives/engine.py#L200-L280)
- [engine.py:450-547](file://backend/tools/archives/engine.py#L450-L547)
- [engine.py:1073-1312](file://backend/tools/archives/engine.py#L1073-L1312)

### Handling Encrypted Archives During Conversion and Splitting
Conversion and splitting endpoints do not accept passwords directly. Their interaction with encryption depends on the underlying operation:

- Conversion: Converts between archive formats using the engine’s conversion logic. If the source archive is encrypted, the conversion pipeline must be able to read it; otherwise, the operation will fail similarly to extraction failures.
- Splitting: Splits archives into equal-sized parts using 7-Zip volume splitting. An encrypted archive may require a password for reading; since the split endpoint does not expose a password parameter, encrypted archives should generally be unlocked first if they need to be split.
- Merging: Reassembles multi-part archives. This is primarily about reassembly and does not decrypt content.

If an encrypted archive is processed by an operation that requires reading its contents, expect failure similar to extraction with an incorrect or missing password.

**Section sources**
- [router.py:200-380](file://backend/tools/archives/router.py#L200-L380)
- [engine.py:547-750](file://backend/tools/archives/engine.py#L547-L750)

### Frontend Interface for Setting and Confirming Passwords
The protection panel supports two modes:

#### Protect Mode
- Requires a password and confirmation.
- For 7Z, offers a toggle to encrypt file names and headers.
- Allows custom output filenames.
- Disables protection if the archive is already detected as encrypted, prompting the user to unlock it first.

#### Unlock Mode
- Requires the current archive password.
- Allows custom output filenames.
- Disables unlocking if the archive is already detected as unlocked.

Visual feedback includes:
- Badges for AES protection and unlocked status.
- Warning banners for already-protected archives.
- Info banners for already-unlocked archives.
- Progress indicators during encryption/decryption.
- Error notifications for validation failures and backend errors.

**Section sources**
- [archive_protect.js:200-520](file://frontend/tools/archives/archive_protect.js#L200-L520)
- [archive_protect.css:1-200](file://frontend/tools/archives/archive_protect.css#L1-L200)

### Practical Examples

#### Add AES-256 Encryption to a ZIP Archive
Steps:
1. Open the archive protection tool.
2. Drop or select a ZIP archive.
3. Choose Protect mode.
4. Enter a strong password and confirm it.
5. Leave header encryption disabled for ZIP unless you specifically need header protection supported by your reader.
6. Optionally set a custom output filename.
7. Click Protect Archive.
8. Wait for progress completion and download the encrypted ZIP.

Backend behavior:
- The frontend calls `/archives/protect`.
- The backend extracts the source archive without a password.
- The backend re-packs it as ZIP with `-mem=AES256`.

**Section sources**
- [archive_protect.js:230-340](file://frontend/tools/archives/archive_protect.js#L230-L340)
- [engine.py:1160-1185](file://backend/tools/archives/engine.py#L1160-L1185)

#### Remove Password from a Sensitive Document Before Sharing
Steps:
1. Open the archive protection tool.
2. Drop or select the encrypted archive.
3. Choose Unlock mode.
4. Enter the current archive password.
5. Optionally set a custom output filename.
6. Click Remove Password & Decrypt.
7. Download the unlocked archive.

Backend behavior:
- The frontend calls `/archives/unlock`.
- The backend extracts with the provided password.
- The backend re-packs into the same format without encryption.

**Section sources**
- [archive_protect.js:360-520](file://frontend/tools/archives/archive_protect.js#L360-L520)
- [engine.py:1223-1312](file://backend/tools/archives/engine.py#L1223-L1312)

#### Batch-Process Password Changes Across Multiple Archives
Current implementation is designed for one archive per request. To batch-process:
1. Repeat the protect or unlock flow for each archive.
2. Use separate output filenames to avoid overwriting.
3. Monitor progress bars and notifications for each job.
4. If automation is needed, wrap the HTTP calls in a script that iterates over files and manages concurrency carefully.

Limitation:
- There is no built-in batch endpoint for multiple archives in the referenced files.
- Each archive requires its own request and job.

**Section sources**
- [router.py:440-515](file://backend/tools/archives/router.py#L440-L515)
- [archive_protect.js:490-674](file://frontend/tools/archives/archive_protect.js#L490-L674)

### Error Scenarios and Compatibility Issues

| Scenario | Expected Behavior | Recommended Action |
|---|---|---|
| Wrong password during unlock | Backend raises a user-friendly error indicating incorrect password. | Re-enter the correct password. |
| Missing password during protect | Backend rejects the request because a password is required. | Provide a password and confirm it. |
| Corrupted encrypted headers | Extraction may fail with partial extraction warnings or empty output. | Verify the archive integrity or try another copy. |
| Incompatible archive implementation | Some archives created by other tools may not be readable by 7-Zip or WinRAR. | Convert to a widely supported format like ZIP first. |
| Already protected archive in protect mode | Frontend warns that unlocking is required first. | Use Unlock mode to remove the existing password. |
| Already unlocked archive in unlock mode | Frontend informs the user that no decryption is required. | Switch to protect mode if you want to add a password. |
| 7-Zip unavailable | Backend reports that 7-Zip must be installed. | Install the Media Module containing 7-Zip. |
| WinRAR unavailable for RAR | Backend reports that RAR engine is unavailable. | Install WinRAR or choose ZIP/7Z output. |

**Section sources**
- [engine.py:200-280](file://backend/tools/archives/engine.py#L200-L280)
- [engine.py:450-547](file://backend/tools/archives/engine.py#L450-L547)
- [engine.py:1073-1312](file://backend/tools/archives/engine.py#L1073-L1312)
- [archive_protect.js:200-360](file://frontend/tools/archives/archive_protect.js#L200-L360)

## Dependency Analysis

```mermaid
graph LR
    FE_JS["archive_protect.js"]
    FE_CSS["archive_protect.css"]
    ARCHIVES_NAV["archives.js"]
    ROUTER["router.py"]
    ENGINE["engine.py"]
    EXTERNAL_7Z["7-Zip"]
    EXTERNAL_RAR["WinRAR"]

    FE_JS --> ROUTER
    FE_CSS --> FE_JS
    ARCHIVES_NAV --> FE_JS
    ROUTER --> ENGINE
    ENGINE --> EXTERNAL_7Z
    ENGINE --> EXTERNAL_RAR
```

**Diagram sources**
- [archive_protect.js:1-674](file://frontend/tools/archives/archive_protect.js#L1-L674)
- [archive_protect.css:1-545](file://frontend/tools/archives/archive_protect.css#L1-L545)
- [archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [router.py:1-520](file://backend/tools/archives/router.py#L1-L520)
- [engine.py:1-1626](file://backend/tools/archives/engine.py#L1-L1626)

**Section sources**
- [archive_protect.js:1-674](file://frontend/tools/archives/archive_protect.js#L1-L674)
- [router.py:1-520](file://backend/tools/archives/router.py#L1-L520)
- [engine.py:1-1626](file://backend/tools/archives/engine.py#L1-L1626)

## Performance Considerations
- Large archives trigger repeated extract-and-repack cycles, which can be CPU-intensive.
- Temporary filesystem usage increases disk I/O during protect and unlock operations.
- RAR creation walks all extracted files to build input paths, which adds overhead proportional to file count.
- Cancellation reduces resource waste by terminating long-running subprocesses promptly.
- Single-file extraction shortcuts reduce unnecessary packaging when the archive contains exactly one file.

Optimization opportunities:
- Avoid unnecessary repacking when the output format and encryption state match the desired state.
- Stream large archives where possible instead of loading full payloads into memory.
- Cache format capabilities and dependency availability to avoid redundant checks.
- Limit progress parsing and UI updates for very large file sets.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Symptoms and Fixes
- **Encryption failed**: Check that the source archive is not already encrypted when protecting, or provide the correct password when unlocking.
- **Incorrect password**: The backend normalizes password errors into clear messages; verify the password and retry.
- **Cannot open file as archive**: The file may be corrupted, incomplete, or not a valid archive.
- **7-Zip is unavailable**: Install the Media Module or ensure the 7-Zip binary is discoverable.
- **RAR engine unavailable**: Install WinRAR or choose ZIP/7Z output.
- **Empty output after encryption or unlocking**: The process may have failed early; check logs and try again with a known-good archive.
- **Path traversal security violation**: The archive contained unsafe paths; this is intentional protection against malicious archives.

### Diagnostic Checklist
1. Verify the archive extension matches the expected format.
2. Confirm whether the archive is already protected or unlocked.
3. Ensure 7-Zip and WinRAR are installed where expected.
4. Try inspecting the archive through `/archives/extract/info`.
5. Test with a small, known-good archive to rule out environment issues.
6. Review error messages returned by the backend for exact failure reasons.

**Section sources**
- [engine.py:200-280](file://backend/tools/archives/engine.py#L200-L280)
- [engine.py:450-547](file://backend/tools/archives/engine.py#L450-L547)
- [engine.py:1073-1312](file://backend/tools/archives/engine.py#L1073-L1312)
- [router.py:200-520](file://backend/tools/archives/router.py#L200-L520)
- [archive_protect.js:200-520](file://frontend/tools/archives/archive_protect.js#L200-L520)

## Conclusion
The archive protection feature integrates a robust frontend workflow with a backend that delegates encryption and decryption to 7-Zip and WinRAR. It supports adding AES-256 protection to ZIP and 7Z archives, optional header encryption for 7Z, and consistent protection for RAR through WinRAR. It also supports removing passwords by extracting and re-packaging archives without encryption.

For secure usage:
- Choose strong, unique passwords.
- Use header encryption when hiding filenames matters.
- Remove passwords before sharing unless recipients need access.
- Handle errors carefully, especially for corrupted or incompatible archives.
- Treat external tool availability and version differences as compatibility factors.

[No sources needed since this section summarizes without analyzing specific files]