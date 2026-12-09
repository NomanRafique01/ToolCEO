# PDF Encrypt & Decrypt

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_tools/encrypt/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)
- [vault_engine.py](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py)
- [encrypt.js](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js)
- [encrypt.css](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.css)
- [README.md](file://README.md)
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
9. [Security Best Practices](#security-best-practices)
10. [Conclusion](#conclusion)

## Introduction
This document explains ToolCEO’s PDF encryption, decryption, and high-security vault features. It covers how to add password protection to PDFs, remove existing security restrictions, configure granular permissions, use the built-in ToolCEO Vault container format, and operate safely with sensitive business or personal documents.

ToolCEO processes files locally on your machine through a FastAPI backend running on `127.0.0.1`. The frontend is an Electron-based interface that lets you drag and drop PDFs, inspect their encryption state, choose encryption settings, and download encrypted or decrypted outputs.

The core encryption engine uses pikepdf for standard PDF encryption and decryption. A separate ToolCEO Vault engine wraps PDFs into a `.tceo` binary container using PBKDF2 key derivation, AES-256-CBC encryption, header scrambling, noise interleaving, zlib compression, and SHA-256 integrity checks.

## Project Structure
The PDF encrypt and decrypt feature spans two main layers:

- Backend Python layer
  - Encryption and decryption logic
  - Encryption inspection
  - ToolCEO Vault container operations
  - FastAPI endpoints exposing `/api/pdf/*` routes
- Frontend JavaScript/CSS layer
  - File picker integration
  - Thumbnail preview
  - Settings panel with tabs
  - Password inputs, strength indicators, permission toggles
  - Progress animation and error display
  - Download card for results

```mermaid
graph TB
    User["User"] --> UI["Electron Frontend<br/>PDF Encrypt / Decrypt UI"]
    UI --> API["FastAPI Router<br/>/api/pdf/*"]
    API --> Engine["PDF Engine<br/>Encrypt / Decrypt / Check"]
    API --> VaultEngine["Vault Engine<br/>.tceo Lock / Unlock / Check"]
    Engine --> Piko["pikepdf"]
    VaultEngine --> CryptoLib["cryptography<br/>AES-256-CBC + PBKDF2"]
```

**Diagram sources**
- [router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [engine.py:1-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L229)
- [vault_engine.py:1-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L274)
- [encrypt.js:1-1387](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L1387)

**Section sources**
- [README.md:1-279](file://README.md#L1-L279)
- [router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [encrypt.js:1-1387](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L1387)

## Core Components
The PDF encryption system has three primary backend components and one main frontend component:

| Component | Responsibility | Key Behaviors |
|---|---|---|
| PDF Engine | Encrypts, decrypts, and inspects standard PDFs | Uses pikepdf; supports AES-256 and RC4/AES-128; maps permission flags; returns structured metadata |
| Vault Engine | Locks and unlocks `.tceo` containers | Validates headers, derives keys with PBKDF2, encrypts compressed payloads, verifies checksums |
| FastAPI Router | Exposes HTTP endpoints | Parses form data, handles errors, returns PDFs or `.tceo` files |
| Frontend Module | User workflow and validation | Renders tabs, validates passwords, shows progress, downloads outputs |

**Section sources**
- [engine.py:1-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L229)
- [vault_engine.py:1-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L274)
- [router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [encrypt.js:1-1387](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L1387)

## Architecture Overview
The tool follows a client-server pattern within one local application:

1. The user drops a PDF or `.tceo` file into the ToolCEO window.
2. The frontend detects whether the file is a standard PDF or a `.tceo` container.
3. For PDFs, the frontend calls the backend to check encryption status, page count, and thumbnail.
4. For `.tceo` files, the frontend calls the backend to inspect container metadata.
5. The user selects Encrypt, Decrypt, or Vault mode.
6. The frontend submits FormData to the appropriate FastAPI endpoint.
7. The backend performs in-memory processing and returns a downloadable file.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend encrypt.js"
    participant BE as "FastAPI router.py"
    participant PE as "PDF engine.py"
    participant VE as "Vault engine.py"

    User->>FE: Drop PDF or .tceo file
    FE->>BE: POST /api/pdf/check-encryption
    BE->>PE: check_pdf_encryption(file_bytes)
    PE-->>BE: {is_encrypted, restrictions}
    BE-->>FE: JSON encryption info

    User->>FE: Choose Encrypt or Decrypt
    FE->>BE: POST /api/pdf/encrypt OR /api/pdf/decrypt
    BE->>PE: encrypt_pdf OR decrypt_pdf
    PE-->>BE: Encrypted or unlocked bytes
    BE-->>FE: application/pdf

    User->>FE: Use ToolCEO Vault
    FE->>BE: POST /api/pdf/vault-lock OR /api/pdf/vault-unlock
    BE->>VE: lock_vault_pdf OR unlock_vault_pdf
    VE-->>BE: .tceo bytes or recovered PDF
    BE-->>FE: application/octet-stream or application/pdf
```

**Diagram sources**
- [encrypt.js:201-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L201-L428)
- [encrypt.js:901-1387](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L901-L1387)
- [router.py:45-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L45-L207)
- [engine.py:15-160](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L15-L160)
- [vault_engine.py:60-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L60-L274)

## Detailed Component Analysis

### Standard PDF Encryption
Standard PDF encryption adds a user password and optional owner password while applying permission restrictions.

Key behaviors:
- Opens the uploaded PDF in memory.
- Rejects already protected PDFs without a password.
- Builds permission objects from frontend checkboxes.
- Selects encryption algorithm based on selected level.
- Saves the encrypted PDF to an in-memory buffer.
- Returns the encrypted PDF as a downloadable attachment.

```mermaid
flowchart TD
    Start(["Start encrypt_pdf"]) --> OpenPDF["Open PDF in BytesIO"]
    OpenPDF --> Valid{"Valid PDF?"}
    Valid -->|No| ErrorInvalid["Raise invalid_file error"]
    Valid -->|Yes| BuildPermissions["Build Permissions object"]
    BuildPermissions --> SetOwnerPassword{"Owner password provided?"}
    SetOwnerPassword -->|No| UseUserPassword["Use user password as owner password"]
    SetOwnerPassword -->|Yes| UseProvidedOwner["Use provided owner password"]
    UseUserPassword --> SelectAlgorithm["Select R value: 256-bit or 128-bit"]
    UseProvidedOwner --> SelectAlgorithm
    SelectAlgorithm --> CreateEncryption["Create Encryption object"]
    CreateEncryption --> SaveEncrypted["Save encrypted PDF to BytesIO"]
    SaveEncrypted --> ReturnBytes["Return encrypted bytes"]
    ErrorInvalid --> End(["End"])
    ReturnBytes --> End
```

**Diagram sources**
- [engine.py:15-60](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L15-L60)
- [engine.py:60-90](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L60-L90)

**Section sources**
- [engine.py:15-90](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L15-L90)
- [router.py:45-90](file://backend/tools/documents/pdf_tools/encrypt/router.py#L45-L90)

### Standard PDF Decryption
Decryption removes password protection by opening the PDF with the correct password and saving it without encryption.

Key behaviors:
- Checks whether the PDF is encrypted.
- Attempts unlock with the provided password.
- Raises incorrect-password or invalid-file errors when needed.
- Saves the unlocked PDF without encryption.
- Returns the unlocked PDF as a downloadable attachment.

```mermaid
flowchart TD
    Start(["Start decrypt_pdf"]) --> CheckEncrypted["Check if PDF is encrypted"]
    CheckEncrypted --> IsEncrypted{"Is encrypted?"}
    IsEncrypted -->|No| NotEncryptedError["Raise not_encrypted error"]
    IsEncrypted -->|Yes| TryUnlock["Try opening with provided password"]
    TryUnlock --> UnlockSuccess{"Unlock success?"}
    UnlockSuccess -->|No| WrongPassword["Raise incorrect_password error"]
    UnlockSuccess -->|Yes| SaveUnencrypted["Save PDF without encryption"]
    SaveUnencrypted --> ReturnUnlocked["Return unlocked bytes"]
    NotEncryptedError --> End(["End"])
    WrongPassword --> End
    ReturnUnlocked --> End
```

**Diagram sources**
- [engine.py:92-160](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L92-L160)

**Section sources**
- [engine.py:92-160](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L92-L160)
- [router.py:92-130](file://backend/tools/documents/pdf_tools/encrypt/router.py#L92-L130)

### Permission Model
The permission model separates access control into two concepts:

| Concept | Purpose | Typical Use |
|---|---|---|
| User password | Controls who can open the PDF | Shareable viewing password |
| Owner password | Controls full modification rights | Administrator or editor access |

Permission flags supported by the engine:

| Flag | Meaning | Default in UI |
|---|---|---:|
| Printing | Allow printing at low or high resolution | Enabled |
| Copying | Allow text/image extraction | Disabled |
| Editing | Allow assembly or other modifications | Disabled |
| Annotations | Allow annotation changes | Disabled |
| Forms | Allow form filling | Disabled |

These flags are mapped to pikepdf permissions during encryption and inspected when checking encryption status.

**Section sources**
- [engine.py:15-60](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L15-L60)
- [engine.py:110-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L110-L229)
- [encrypt.js:201-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L201-L428)

### Encryption Standards
The tool supports two PDF encryption levels:

| Level | Algorithm Family | Security Notes |
|---|---|---|
| 128-bit | RC4 or AES-128 depending on PDF revision | Lower compatibility cost, weaker than AES-256 |
| 256-bit | AES-256 via Revision 6 | Stronger modern encryption |

The frontend defaults to 256-bit AES. The backend chooses the revision value based on the selected encryption level.

**Section sources**
- [engine.py:15-60](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L15-L60)
- [encrypt.js:201-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L201-L428)

### ToolCEO Vault Container
The ToolCEO Vault format provides stronger protection than standard PDF encryption by wrapping the PDF inside a proprietary `.tceo` binary container.

Vault specifications implemented in code:

| Property | Value |
|---|---|
| Magic header | `TCEOVLT\0` |
| Version byte | `0x02` |
| Salt length | 32 random bytes |
| IV length | 16 random bytes |
| Key derivation | PBKDF2-SHA256 with 600,000 iterations |
| Payload encryption | AES-256-CBC with PKCS7 padding |
| Compression | zlib level 9 |
| Noise interleaving | Deterministic random noise inserted after every 7-byte block |
| Header scrambling | Original `%PDF-...` header replaced with fixed scrambled bytes |
| Integrity | SHA-256 checksum over all preceding container bytes |

```mermaid
classDiagram
    class VaultLock {
        +validate_password_length()
        +open_and_strip_existing_pdf_protection()
        +scramble_pdf_header()
        +interleave_noise_bytes()
        +compress_with_zlib()
        +derive_aes_key()
        +encrypt_payload()
        +assemble_container()
        +compute_checksum()
    }

    class VaultUnlock {
        +validate_min_size()
        +validate_magic_header()
        +verify_checksum()
        +parse_version_salt_iv_hint()
        +derive_aes_key()
        +decrypt_payload()
        +decompress_payload()
        +remove_noise_interleaving()
        +restore_pdf_header()
    }

    class VaultCheck {
        +check_is_tceo()
        +read_version()
        +detect_hint()
        +detect_tampering()
    }

    VaultLock --> VaultUnlock : "uses same cryptographic parameters"
    VaultCheck --> VaultUnlock : "shares header parsing"
```

**Diagram sources**
- [vault_engine.py:1-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L274)

Important note about the frontend documentation banner: the UI banner mentions AES-256-GCM, but the actual implementation uses AES-256-CBC. Consumers should rely on the backend implementation rather than the banner text.

**Section sources**
- [vault_engine.py:1-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L274)
- [encrypt.js:501-900](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L501-L900)

### User Interface Workflow

#### File Selection and Detection
- The frontend accepts `.pdf` files and `.tceo` files.
- If a non-PDF file is dropped, a warning notification is shown.
- For `.tceo` files, the frontend reads the first bytes and calls the vault-check endpoint.
- For PDFs, the frontend calls encryption inspection, page-count, and thumbnail endpoints concurrently.
- An offline fallback extracts page count and thumbnail when the backend is unreachable.

#### Settings Panel Tabs
The settings panel has three modes:

| Tab | When Visible | Purpose |
|---|---|---|
| Encrypt PDF | Loaded PDF without vault mode | Add password protection and permission restrictions |
| Decrypt PDF | Loaded PDF that is encrypted | Remove password protection |
| ToolCEO Vault | Either loaded PDF or `.tceo` file | Lock PDF into `.tceo` or unlock `.tceo` |

#### Password Creation and Strength Indicators
For standard PDF encryption:
- User password and confirm password are required.
- Strength indicator labels:
  - Less than 6 characters: Weak
  - At least 6 characters but missing uppercase or digit: Medium
  - Otherwise: Strong

For ToolCEO Vault locking:
- Minimum 4 characters enforced by backend.
- Strength indicator labels:
  - Less than 4 characters: Too Short
  - Less than 8 characters: Fair
  - Otherwise: Vault Grade

#### Permission Settings
Advanced permissions are hidden under a collapsible section. Users can toggle:
- Printing
- Copying
- Editing
- Annotations
- Form filling

#### Decryption Workflow
- If the PDF is not encrypted, the Decrypt tab disables the submit button and warns the user.
- If encrypted, the user enters the current password.
- On success, the backend returns an unlocked PDF.
- On failure, the frontend highlights the password field and shows an error message.

#### Vault Workflow
- Vault Lock takes a standard PDF and produces a `.tceo` file.
- Vault Unlock takes a `.tceo` file and recovers the original PDF.
- If the vault container is tampered, the frontend shows a tamper warning badge.
- If the vault contains an encrypted hint, the frontend shows a hint notice.

**Section sources**
- [encrypt.js:1-200](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L200)
- [encrypt.js:201-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L201-L428)
- [encrypt.js:501-900](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L501-L900)
- [encrypt.js:901-1387](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L901-L1387)
- [encrypt.css:1-200](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.css#L1-L200)

## Dependency Analysis
The main runtime dependencies are:

| Layer | Dependency | Role |
|---|---|---|
| Backend | FastAPI | HTTP routing and request handling |
| Backend | pikepdf | PDF parsing, encryption, decryption, and metadata inspection |
| Backend | cryptography | AES-256-CBC cipher used by the vault engine |
| Frontend | Electron | Desktop shell and local browser context |
| Frontend | Fetch API | Calls local FastAPI endpoints |

```mermaid
graph LR
    FEJS["encrypt.js"] --> FETCH["Fetch API"]
    FETCH --> ROUTER["router.py FastAPI"]
    ROUTER --> ENGINE["engine.py"]
    ROUTER --> VAULT["vault_engine.py"]
    ENGINE --> PIKE["pikepdf"]
    VAULT --> CRYPTO["cryptography"]
```

**Diagram sources**
- [encrypt.js:901-1387](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L901-L1387)
- [router.py:1-44](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L44)
- [engine.py:1-20](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L20)
- [vault_engine.py:1-60](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L60)

**Section sources**
- [router.py:1-44](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L44)
- [engine.py:1-20](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L20)
- [vault_engine.py:1-60](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L60)
- [encrypt.js:901-1387](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L901-L1387)

## Performance Considerations
- All PDF operations run in memory using `BytesIO`, which avoids temporary disk writes during encryption and decryption.
- Large PDFs consume RAM proportional to file size because the entire payload is read into memory before processing.
- Vault locking compresses the payload with zlib at maximum compression level, which may increase CPU usage but reduces encrypted payload size.
- Vault unlocking performs multiple steps: checksum verification, PBKDF2 key derivation, AES decryption, decompression, noise removal, and header restoration.
- The frontend uses a smooth progress controller that animates progress even when the backend does not stream progress, preventing UI freezes.
- Long-running operations have a timeout mechanism that aborts requests after approximately 90 seconds.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Weak Password Errors
**Symptoms:**
- Standard PDF encryption submit button remains disabled.
- Strength indicator shows Weak or Medium.

**Causes:**
- User password is shorter than 6 characters.
- Password lacks required complexity for Medium or Strong ratings.

**Resolution:**
- Enter a longer password.
- Include uppercase letters and digits to reach Medium or Strong.
- Confirm the password matches exactly.

**Section sources**
- [encrypt.js:501-560](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L501-L560)

### Vault Password Too Short
**Symptoms:**
- Submit button is disabled.
- Strength label says Too Short (Min 4).
- Backend raises a password-too-short error.

**Causes:**
- Vault password is fewer than 4 characters.

**Resolution:**
- Use at least 4 characters.
- Prefer 8+ characters for better vault-grade strength indication.

**Section sources**
- [encrypt.js:560-640](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L560-L640)
- [vault_engine.py:80-120](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L80-L120)

### Incorrect Password During Decryption
**Symptoms:**
- Decrypt or Vault Unlock fails.
- Password input gets highlighted.
- Notification shows Incorrect Password.

**Causes:**
- Wrong user password for standard PDF decryption.
- Wrong vault master password for `.tceo` unlocking.
- Corrupted or tampered `.tceo` container.

**Resolution:**
- Verify the password carefully.
- For `.tceo` files, check the tampered badge before unlocking.
- Ensure the file has not been altered outside ToolCEO.

**Section sources**
- [encrypt.js:700-820](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L700-L820)
- [encrypt.js:1100-1387](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1100-L1387)
- [router.py:20-44](file://backend/tools/documents/pdf_tools/encrypt/router.py#L20-L44)
- [vault_engine.py:160-230](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L160-L230)

### Permission Conflicts
**Symptoms:**
- A recipient cannot print, copy, edit, annotate, or fill forms despite having the user password.

**Causes:**
- Permission flags were disabled during encryption.
- The PDF was originally encrypted with restrictive owner permissions.

**Resolution:**
- Re-encrypt the PDF with desired permissions enabled.
- Use the owner password if full editing rights are required.
- Review the encryption inspection response to see current restriction flags.

**Section sources**
- [engine.py:15-60](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L15-L60)
- [engine.py:110-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L110-L229)

### Encrypted PDF Compatibility Problems
**Symptoms:**
- Some PDF readers cannot open the encrypted file.
- Features such as copying or editing are unavailable.

**Causes:**
- Older PDF readers do not support newer encryption revisions.
- Restrictive permissions were applied.
- The file was opened with only the user password while owner-only actions were attempted.

**Resolution:**
- Try a modern PDF reader.
- Use the correct password type: user password for opening, owner password for full modification.
- Re-encrypt with more permissive flags if sharing allows it.

**Section sources**
- [engine.py:15-60](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L15-L60)
- [engine.py:110-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L110-L229)

### Vault Access Failures
**Symptoms:**
- Vault Unlock reports wrong password.
- Vault Check reports unsupported version or tampered container.
- Vault Lock fails with invalid PDF.

**Causes:**
- Wrong vault password.
- Corrupted `.tceo` file.
- File was modified after creation.
- Source PDF was already password protected with an unknown password.

**Resolution:**
- Do not guess passwords repeatedly if the file may be tampered; verify integrity first.
- Recover the original unprotected PDF and re-lock it.
- Keep backups of `.tceo` files and master passwords.

**Section sources**
- [vault_engine.py:120-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L120-L274)
- [encrypt.js:501-900](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L501-L900)

## Security Best Practices

### Password Storage
- Store strong passwords in a dedicated password manager or enterprise vault.
- Avoid storing passwords in plain text, notes, email drafts, or shared drives.
- Use different passwords for standard PDF encryption and ToolCEO Vault locking.
- Treat the vault master password as a high-value credential because it protects the entire `.tceo` container.

### Credential Management Integration
ToolCEO’s current implementation does not integrate directly with external vault providers. Recommended practices:
- Generate strong passwords using a trusted password manager.
- Copy and paste passwords into ToolCEO instead of typing them into logs or chat tools.
- Clear clipboard history after use where supported by your environment.
- For team workflows, share passwords through secure channels rather than embedding them in files.

### Data Privacy During Processing
- ToolCEO processes files locally; there is no upload to remote servers.
- Files are held in memory during encryption and decryption.
- Temporary files are not written to disk by the encryption engine.
- Avoid running ToolCEO on untrusted shared workstations where memory scraping is possible.

### Choosing Between Standard Encryption and Vault Mode
| Scenario | Recommended Approach | Reason |
|---|---|---|
| Secure internal PDF sharing | Standard PDF encryption with 256-bit AES and restricted permissions | Broad compatibility and simple password sharing |
| Highly sensitive long-term storage | ToolCEO Vault `.tceo` | Stronger key derivation, integrity checking, and proprietary container |
| Forgotten password on your own document | Standard decryption if you know the password | Removes PDF-level protection |
| Unknown password on your own document | Recovery through password manager or backup; do not assume brute-force will succeed | Modern encryption is designed to resist guessing |

**Section sources**
- [README.md:1-279](file://README.md#L1-L279)
- [engine.py:15-90](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L15-L90)
- [vault_engine.py:1-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L274)

## Conclusion
ToolCEO’s PDF encryption and decryption tools provide a practical balance between usability and security. Standard PDF encryption supports flexible permission controls and both 128-bit and 256-bit algorithms. The ToolCEO Vault format adds another layer of protection through PBKDF2 key derivation, AES-256-CBC encryption, noise interleaving, header scrambling, and SHA-256 integrity verification.

For everyday sensitive documents, use standard PDF encryption with a strong password and carefully chosen permissions. For long-term or highly confidential records, prefer the `.tceo` vault container and protect its master password with a secure credential management system. Always back up originals, keep passwords safe, and avoid sharing sensitive content through insecure channels.