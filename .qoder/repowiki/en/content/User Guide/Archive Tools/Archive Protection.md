# Archive Protection

<cite>
**Referenced Files in This Document**
- [archive_protect.js](file://frontend/tools/archives/archive_protect.js)
- [archive_protect.css](file://frontend/tools/archives/archive_protect.css)
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Security Analysis](#security-analysis)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction
This document explains ToolCEO’s archive protection features: how existing archives are password-protected or unlocked, which algorithms and tools are used, what the user workflow looks like, and what security considerations apply. The implementation is a client-server system:

- The frontend UI collects the archive file, password, output format, and optional header encryption preference.
- The backend receives the request, validates inputs, runs an asynchronous job, and returns progress via a job store.
- Actual archive operations are delegated to external command-line tools through a Python engine:
  - 7-Zip for ZIP, 7Z, and other supported formats.
  - WinRAR CLI for RAR files.

The feature supports three primary protected output formats:

| Format | Encryption method used by ToolCEO | Header encryption behavior |
|---|---|---|
| ZIP | AES-256 via 7-Zip | Not controlled by ToolCEO; standard ZIP AES encryption is applied |
| 7Z | AES-256 via 7-Zip | Optional toggle controls whether file names and headers are encrypted |
| RAR | AES-256 via WinRAR CLI | Headers are always encrypted when protecting with RAR |

## Project Structure
Archive protection spans four main files:

- Frontend tool module: `frontend/tools/archives/archive_protect.js`
- Frontend styles: `frontend/tools/archives/archive_protect.css`
- Backend archive engine: `backend/tools/archives/engine.py`
- Backend API router: `backend/tools/archives/router.py`

```mermaid
graph TB
    User["User"] --> FEUI["Frontend Archive Protect UI<br/>archive_protect.js"]
    FEUI --> API["Backend Archive API<br/>/archives/protect<br/>/archives/unlock"]
    API --> Router["Router<br/>router.py"]
    Router --> Engine["Engine<br/>engine.py"]
    Engine --> External7Zip["External Tool: 7-Zip"]
    Engine --> ExternalRar["External Tool: WinRAR CLI"]
    Engine --> TempFS["Temporary Directory"]
    TempFS --> Result["Protected or Unlocked Archive Bytes"]
    Result --> API
    API --> FEUI
```

**Diagram sources**
- [archive_protect.js:1-60](file://frontend/tools/archives/archive_protact.js#L1-L60)
- [router.py:370-395](file://backend/tools/archives/router.py#L370-L395)
- [router.py:425-445](file://backend/tools/archives/router.py#L425-L445)
- [engine.py:1065-1350](file://backend/tools/archives/engine.py#L1065-L1350)

**Section sources**
- [archive_protect.js:1-60](file://frontend/tools/archives/archive_protect.js#L1-L60)
- [router.py:1-20](file://backend/tools/archives/router.py#L1-L20)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)

## Core Components

### Frontend Archive Protect Module
The frontend module provides:

- File picking validation for archive extensions such as ZIP, RAR, 7Z, TAR variants, ISO, DMG, WIM, and CAB.
- An interactive panel that switches between:
  - **Protect**: set a new password and optionally encrypt headers.
  - **Unlock**: remove password protection from an already protected archive.
- A local password strength indicator using length, uppercase/lowercase letters, digits, and special characters.
- Submission of protect and unlock requests to the backend.
- Progress reporting through server-sent events and the shared background job bar.

Key responsibilities:

| Responsibility | Implementation detail |
|---|---|
| Detect selected archive format | Extension-based detection defaults to ZIP when unknown |
| Inspect encryption status | Calls the archive inspection endpoint before showing settings |
| Validate protect input | Requires matching passwords and displays warnings |
| Build FormData payload | Sends file, password, output format, header encryption flag, and output filename |
| Handle errors | Shows notifications for missing passwords, mismatched passwords, and server errors |

**Section sources**
- [archive_protect.js:1-60](file://frontend/tools/archives/archive_protect.js#L1-L60)
- [archive_protect.js:201-550](file://frontend/tools/archives/archive_protect.js#L201-L550)
- [archive_protect.js:551-674](file://frontend/tools/archives/archive_protect.js#L551-L674)

### Password Strength Indicator
The frontend uses a simple scoring algorithm:

| Condition | Score contribution |
|---|---:|
| Length at least 6 | +1 |
| Length at least 10 | +1 |
| Contains both uppercase and lowercase letters | +1 |
| Contains digits | +1 |
| Contains non-alphanumeric characters | +1 |

Result classification:

| Score range | Label | Color meaning |
|---:|---|---|
| 1 | Weak | Red |
| 2–3 | Medium | Amber |
| 4–5 | Strong | Green |

Important note: this is a **user-facing heuristic**, not a cryptographic requirement. It does not enforce minimum length, complexity, or resistance to brute-force attacks.

**Section sources**
- [archive_protect.js:80-110](file://frontend/tools/archives/archive_protect.js#L80-L110)

### Backend Archive Engine
The engine implements two core password-related functions:

#### `protect_archive`
Encrypts an archive by:

1. Validating input bytes, password, and output format.
2. Locating the 7-Zip executable.
3. Extracting the source archive into a temporary directory without a password.
4. Re-packing into the requested format with AES-256.
5. Returning encrypted bytes, a safe output filename, and MIME type.

Supported output formats:

| Output format | Command behavior |
|---|---|
| ZIP | Uses 7-Zip with `-mem=AES256` and `-p{password}` |
| 7Z | Uses 7-Zip with `-t7z`, password, and optional header encryption via `-mhe=on` |
| RAR | Uses WinRAR CLI with `-p{password}` and `-hp{password}`, which also encrypts headers |

Error handling includes:

- Empty archive input.
- Missing password.
- Unsupported output format.
- Missing 7-Zip or WinRAR executables.
- Extraction failure suggesting the source archive is already protected.
- Empty or missing output file after encryption.

#### `unlock_archive`
Removes password protection by:

1. Validating input bytes and password.
2. Locating 7-Zip.
3. Detecting the archive format from the original filename.
4. Extracting the archive with the provided password.
5. Re-packing into the same format without a password.
6. Returning unencrypted bytes, a safe output filename, and MIME type.

Error handling includes:

- Empty archive input.
- Missing password.
- Missing 7-Zip executable.
- Wrong password or header decryption failure.
- No extracted items.
- Empty or missing output file after unlocking.

**Section sources**
- [engine.py:1065-1220](file://backend/tools/archives/engine.py#L1065-L1220)
- [engine.py:1223-1350](file://backend/tools/archives/engine.py#L1223-L1350)

### Backend Archive Router
The router exposes two HTTP endpoints relevant to archive protection:

| Endpoint | Method | Purpose | Request fields | Response |
|---|---|---|---|---|
| `/api/archives/protect` | POST | Add AES-256 password protection | `file`, `password`, `output_format`, `encrypt_header`, `output_filename` | Job ID |
| `/api/archives/unlock` | POST | Remove password protection | `file`, `password`, `output_filename` | Job ID |

Both endpoints:

- Read the uploaded file into memory.
- Create a job.
- Submit a background task to the job executor.
- Return an immediate job ID so the frontend can poll progress.

Errors are stored in the job store rather than returned directly during execution, because these operations may be long-running.

**Section sources**
- [router.py:341-395](file://backend/tools/archives/router.py#L341-L395)
- [router.py:400-445](file://backend/tools/archives/router.py#L400-L445)

## Architecture Overview
The end-to-end flow for protecting an archive is:

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend archive_protect.js"
    participant API as "FastAPI /archives/protect"
    participant Job as "Job Executor"
    participant Eng as "Engine protect_archive"
    participant Zip as "7-Zip / WinRAR"
    
    User->>FE: Select archive, enter password, choose format
    FE->>API: POST /archives/protect with FormData
    API->>Job: Submit protect job
    API-->>FE: {job_id}
    FE->>FE: Open SSE progress stream
    
    Job->>Eng: protect_archive(bytes, filename, password, format, encrypt_header)
    Eng->>Zip: Extract source archive (no password)
    Zip-->>Eng: Extracted files
    Eng->>Zip: Repack with AES-256 password
    Zip-->>Eng: Encrypted archive
    Eng-->>Job: Result bytes, filename, media_type
    Job-->>API: Set job done
    API-->>FE: SSE event with progress and result metadata
```

**Diagram sources**
- [archive_protect.js:551-674](file://frontend/tools/archives/archive_protect.js#L551-L674)
- [router.py:370-395](file://backend/tools/archives/router.py#L370-L395)
- [engine.py:1065-1220](file://backend/tools/archives/engine.py#L1065-L1220)

The unlock flow is similar but starts by extracting with a password and repacking without one.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend archive_protect.js"
    participant API as "FastAPI /archives/unlock"
    participant Job as "Job Executor"
    participant Eng as "Engine unlock_archive"
    participant Zip as "7-Zip"
    
    User->>FE: Select protected archive, enter current password
    FE->>API: POST /archives/unlock with FormData
    API->>Job: Submit unlock job
    API-->>FE: {job_id}
    FE->>FE: Open SSE progress stream
    
    Job->>Eng: unlock_archive(bytes, filename, password)
    Eng->>Zip: Extract with password
    Zip-->>Eng: Extracted files
    Eng->>Zip: Repack without password
    Zip-->>Eng: Unlocked archive
    Eng-->>Job: Result bytes, filename, media_type
    Job-->>API: Set job done
    API-->>FE: SSE event with progress and result metadata
```

**Diagram sources**
- [archive_protect.js:551-674](file://frontend/tools/archives/archive_protect.js#L551-L674)
- [router.py:425-445](file://backend/tools/archives/router.py#L425-L445)
- [engine.py:1223-1350](file://backend/tools/archives/engine.py#L1223-L1350)

## Detailed Component Analysis

### Protect Workflow
The protect workflow transforms an existing archive into a new encrypted archive. It does not modify the original file in place.

```mermaid
flowchart TD
    Start(["Start protect"]) --> ValidateInput["Validate archive bytes, password, and output format"]
    ValidateInput --> Find7Zip["Find 7-Zip executable"]
    Find7Zip --> ExtractSource["Extract source archive without password"]
    ExtractSource --> SourceOk{"Extraction succeeded?"}
    SourceOk -->|No| ProtectError["Raise extraction error<br/>possibly already protected"]
    SourceOk -->|Yes| PrepareOutput["Build safe output name and suffix"]
    PrepareOutput --> ChooseFormat{"Output format"}
    ChooseFormat -->|ZIP| ZipAES["Repack with AES-256"]
    ChooseFormat -->|7Z| SevenZip["Repack with AES-256<br/>optional header encryption"]
    ChooseFormat -->|RAR| RarEnc["Repack with WinRAR<br/>always encrypt headers"]
    ZipAES --> CheckOutput["Check output file exists and is non-empty"]
    SevenZip --> CheckOutput
    RarEnc --> CheckOutput
    CheckOutput --> Success(["Return encrypted bytes, filename, MIME type"])
```

**Diagram sources**
- [engine.py:1065-1220](file://backend/tools/archives/engine.py#L1065-L1220)

### Unlock Workflow
The unlock workflow removes password protection and returns an unencrypted archive in the same detected format.

```mermaid
flowchart TD
    Start(["Start unlock"]) --> ValidateInput["Validate archive bytes and password"]
    ValidateInput --> Find7Zip["Find 7-Zip executable"]
    Find7Zip --> DetectFormat["Detect format from filename"]
    DetectFormat --> ExtractWithPassword["Extract archive with provided password"]
    ExtractWithPassword --> ExtractionOk{"Extraction succeeded?"}
    ExtractionOk -->|No| UnlockError["Raise incorrect password or empty archive error"]
    ExtractionOk -->|Yes| UnwrapTar["Unwrap nested .tar if present"]
    UnwrapTar --> RepackNoPassword["Repack without password"]
    RepackNoPassword --> CheckOutput["Check output file exists and is non-empty"]
    CheckOutput --> Success(["Return unencrypted bytes, filename, MIME type"])
```

**Diagram sources**
- [engine.py:1223-1350](file://backend/tools/archives/engine.py#L1223-L1350)

### Supported Formats and Behavior

| Operation | ZIP | 7Z | RAR | Other extractable formats |
|---|---|---|---|---|
| Protect supported | Yes | Yes | Yes | No explicit protect support |
| Unlock supported | Yes | Yes | Yes | Yes if 7-Zip can extract it |
| Encryption algorithm | AES-256 via 7-Zip | AES-256 via 7-Zip | AES-256 via WinRAR CLI | N/A for protect; unlock uses 7-Zip extraction |
| Header encryption control | Not exposed | Optional toggle | Always enabled by implementation | N/A |
| Output format preservation | New ZIP | New 7Z | New RAR | Same detected format on unlock |

**Section sources**
- [engine.py:1065-1220](file://backend/tools/archives/engine.py#L1065-L1220)
- [engine.py:1223-1350](file://backend/tools/archives/engine.py#L1223-L1350)

### Security Algorithms
ToolCEO does not implement cryptography itself. It delegates to external tools:

- **ZIP**: Uses 7-Zip’s ZIP AES mode with `-mem=AES256`.
- **7Z**: Uses 7-Zip’s native 7-Zip compression with AES-256.
- **RAR**: Uses WinRAR CLI with password flags.

This means security depends on:

- The installed version of 7-Zip.
- The installed version of WinRAR CLI.
- Whether those tools support the intended cipher modes.
- Whether the archive format itself is vulnerable to known weaknesses.

**Section sources**
- [engine.py:1155-1200](file://backend/tools/archives/engine.py#L1155-L1200)

### Password Requirements
There are no strict cryptographic password requirements enforced by the backend. The only enforced rules are:

- The password must be present for protect and unlock.
- The frontend requires the confirm password field to match the entered password for protect.
- The frontend shows a weak/medium/strong indicator based on a simple heuristic.

The backend does not validate password length, character class diversity, entropy, or resistance to guessing attacks.

**Section sources**
- [engine.py:1093-1100](file://backend/tools/archives/engine.py#L1093-L1100)
- [engine.py:1241-1245](file://backend/tools/archives/engine.py#L1241-L1245)
- [archive_protect.js:80-110](file://frontend/tools/archives/archive_protect.js#L80-L110)
- [archive_protect.js:470-530](file://frontend/tools/archives/archive_protect.js#L470-L530)

### Encryption Key Management
From ToolCEO’s perspective:

- Passwords are passed as form fields to the backend.
- They are not stored in persistent application state.
- They are used to invoke external commands.
- Temporary directories are created under OS-managed temp locations and removed after processing.
- No key derivation function, salt, or secure vault is implemented in the code analyzed here.

This implies that the operational security model relies on:

- TLS termination at the reverse proxy or load balancer if the backend is exposed over HTTPS.
- Secure transport between the browser and backend.
- Proper process isolation and permissions for 7-Zip and WinRAR.
- Careful handling of logs and error messages to avoid leaking passwords.

**Section sources**
- [engine.py:1121-1135](file://backend/tools/archives/engine.py#L1121-L1135)
- [engine.py:1278-1295](file://backend/tools/archives/engine.py#L1278-L1295)

### Compatibility Considerations
Because ToolCEO wraps external tools, compatibility varies by platform and installed software:

- ZIP and 7Z rely on 7-Zip being available through the platform discovery helper.
- RAR relies on WinRAR CLI being discoverable.
- Older archive readers may not support ZIP AES correctly.
- Some 7-Zip-created archives may not open in older versions of other software.
- RAR archives require WinRAR-compatible software to open.
- Header encryption changes metadata visibility and may affect tools that inspect archives without decrypting first.

**Section sources**
- [engine.py:1095-1105](file://backend/tools/archives/engine.py#L1095-L1105)
- [engine.py:1185-1200](file://backend/tools/archives/engine.py#L1185-L1200)

## Dependency Analysis

```mermaid
graph LR
    FEJS["archive_protect.js"] --> APIRoutes["router.py"]
    APIRoutes --> EnginePy["engine.py"]
    EnginePy --> PlatformTools["platform_tools.find_7zip / find_rar"]
    EnginePy --> External7Zip["7-Zip CLI"]
    EnginePy --> ExternalRar["WinRAR CLI"]
    APIRoutes --> JobStore["jobs.py / job_executor.py"]
```

**Diagram sources**
- [archive_protect.js:1-60](file://frontend/tools/archives/archive_protect.js#L1-L60)
- [router.py:1-20](file://backend/tools/archives/router.py#L1-L20)
- [engine.py:1-20](file://backend/tools/archives/engine.py#L1-L20)

### Coupling and Cohesion
- The frontend is loosely coupled to the backend through HTTP endpoints.
- The router is cohesive around archive operations and delegates heavy work to the engine.
- The engine encapsulates command execution, progress parsing, cancellation, and error mapping.
- External tools are integration points rather than internal dependencies.

### Potential Circular Dependencies
No circular imports are visible in the analyzed files. The dependency direction is clearly frontend → router → engine → external tools.

**Section sources**
- [router.py:1-20](file://backend/tools/archives/router.py#L1-L20)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)

## Performance Considerations
- Both protect and unlock run as background jobs, allowing large archives to be processed asynchronously.
- Progress is streamed through server-sent events.
- 7-Zip and WinRAR are invoked as separate processes.
- Temporary directories hold extracted content before re-packaging, doubling disk usage temporarily.
- Large archives therefore incur:
  - Memory pressure from reading the upload into memory.
  - Disk I/O for extraction and re-packaging.
  - CPU time for compression and encryption.

Recommendations:

- Monitor disk space in temporary directories.
- Avoid running many concurrent protect/unlock jobs on constrained systems.
- Use compression levels appropriate to performance needs; the engine uses default or explicit options depending on the tool.
- Consider streaming uploads to reduce peak memory use if future enhancements add that capability.

[No sources needed since this section provides general guidance]

## Security Analysis

### Threat Model
- **Password exposure in transit**: If the backend is not behind TLS, passwords may be intercepted.
- **Password exposure in logs**: Error messages and command outputs should not log sensitive values.
- **Brute-force attacks**: Without rate limiting, repeated unlock attempts could try many passwords.
- **Header metadata leakage**: For ZIP and unprotected 7Z archives, filenames and directory structure may remain visible.
- **Tool vulnerability surface**: Bugs in 7-Zip or WinRAR could affect archive handling.
- **In-place modification risk**: The implementation writes to temporary directories and returns new bytes, reducing direct in-place modification risk.

### Current Safeguards
- Protect requires a password.
- Unlock requires a password.
- Wrong passwords are mapped to user-friendly errors.
- Temporary directories are scoped and cleaned up.
- The frontend prevents submit without matching confirm passwords.

### Recommendations
1. Enforce stronger password policies at the API layer, not only in the UI.
2. Add rate limiting for protect and unlock endpoints.
3. Avoid logging passwords, raw command lines, or archive contents.
4. Prefer TLS termination at the reverse proxy.
5. Validate and sanitize all external tool output.
6. Audit 7-Zip and WinRAR versions regularly.
7. Document that header encryption hides metadata only from clients that cannot decrypt.
8. Consider adding a zero-password option for users who intentionally want unencrypted archives, while making the risk explicit.
9. Add integrity verification where appropriate, such as comparing checksums of extracted and repacked content for critical workflows.

**Section sources**
- [engine.py:1093-1100](file://backend/tools/archives/engine.py#L1093-L1100)
- [engine.py:1241-1245](file://backend/tools/archives/engine.py#L1241-L1245)
- [engine.py:1295-1311](file://backend/tools/archives/engine.py#L1295-L1311)
- [archive_protect.js:470-530](file://frontend/tools/archives/archive_protect.js#L470-L530)

## Troubleshooting Guide

### Common Errors and Resolutions

| Symptom | Likely cause | Resolution |
|---|---|---|
| “Selected archive file is empty” | Upload did not include file data | Re-select the archive file |
| “A password is required to protect an archive” | Protect submitted without password | Enter a password and confirm it |
| “Unsupported protection format” | Invalid output format | Use ZIP, 7Z, or RAR |
| “7-Zip is unavailable” | Media Module or 7-Zip not installed | Install the required Media Module and 7-Zip |
| “rar.exe is unavailable” | WinRAR CLI not found | Install WinRAR CLI or configure its location |
| “Cannot extract source archive” | Source archive may already be protected or corrupted | Unlock first or verify archive integrity |
| “Incorrect password” | Wrong unlock password | Re-enter the correct archive password |
| “Encryption produced an empty or missing file” | External tool failed silently or output was invalid | Retry with a different format or check external tool installation |
| “Unlocking produced an empty or missing file” | Extraction or repack failed | Verify password and archive integrity |

### Frontend Validation Issues
- Mismatched confirm passwords prevent submission.
- Archives already marked as protected show a warning advising the user to unlock first.
- Archives already marked as unlocked show an informational notice indicating no decryption is needed.

**Section sources**
- [engine.py:1093-1100](file://backend/tools/archives/engine.py#L1093-L1100)
- [engine.py:1135-1145](file://backend/tools/archives/engine.py#L1135-L1145)
- [engine.py:1295-1311](file://backend/tools/archives/engine.py#L1295-L1311)
- [engine.py:1345-1350](file://backend/tools/archives/engine.py#L1345-L1350)
- [archive_protect.js:201-260](file://frontend/tools/archives/archive_protect.js#L201-L260)
- [archive_protect.js:470-530](file://frontend/tools/archives/archive_protect.js#L470-L530)

## Conclusion
ToolCEO’s archive protection feature provides a practical way to add or remove password protection for ZIP, 7Z, and RAR archives. The implementation delegates cryptography to well-known external tools: 7-Zip for ZIP and 7Z, and WinRAR CLI for RAR. The workflow is asynchronous, progress-driven, and centered on temporary files rather than in-place modification.

For strong security, operators should treat ToolCEO as an orchestration layer rather than a cryptographic implementation. Security depends on proper transport security, robust external tool versions, sensible password policies, careful logging, and awareness of format-specific compatibility limitations. Users should understand that unlocking replaces the archive with an unencrypted copy, while protecting creates a new encrypted archive.

[No sources needed since this section summarizes without analyzing specific files]