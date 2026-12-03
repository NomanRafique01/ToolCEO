# PDF Encrypt/Decrypt

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_tools/encrypt/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)
- [vault_engine.py](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py)
- [encrypt.js](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js)
- [encrypt.css](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.css)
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
The PDF Encrypt/Decrypt tool is a frontend and backend feature that lets users:
- Protect PDFs with passwords and permission restrictions.
- Unlock password-protected PDFs by supplying the correct password.
- Inspect encryption status, permissions, and encryption strength.
- Store PDFs inside the ToolCEO Vault `.tceo` container for high-security handling.

It supports two layers of protection:
- Standard PDF encryption using `pikepdf`, including RC4/AES-128 and AES-256 modes controlled by an encryption level selector.
- A proprietary `.tceo` vault format that wraps a PDF in an encrypted binary container with integrity checking, optional encrypted hints, compression, noise interleaving, and key derivation.

## Project Structure
The PDF Encrypt/Decrypt feature spans a small but focused set of files:

```mermaid
graph TB
  FE_UI["Frontend UI<br/>encrypt.js"]
  FE_CSS["Frontend Styles<br/>encrypt.css"]
  API["FastAPI Router<br/>router.py"]
  ENG["PDF Engine<br/>engine.py"]
  VAULT["ToolCEO Vault Engine<br/>vault_engine.py"]
  PDK["External Library<br/>pikepdf"]
  CRYPTO["External Library<br/>cryptography"]

  FE_UI --> API
  FE_CSS --> FE_UI
  API --> ENG
  API --> VAULT
  ENG --> PDK
  VAULT --> PDK
  VAULT --> CRYPTO
```

**Diagram sources**
- [encrypt.js:1-60](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L60)
- [encrypt.css:1-40](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.css#L1-L40)
- [router.py:1-40](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L40)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L30)
- [vault_engine.py:1-30](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L30)

**Section sources**
- [router.py:1-30](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L30)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L30)
- [vault_engine.py:1-30](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L30)
- [encrypt.js:1-60](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L60)
- [encrypt.css:1-40](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.css#L1-L40)

## Core Components
- Frontend UI module renders three modes: encrypt, decrypt, and ToolCEO Vault. It collects user credentials, permission toggles, encryption level, output filenames, and file uploads.
- Backend router exposes FastAPI endpoints under `/pdf` for standard encryption, decryption, encryption inspection, and vault locking/unlocking/checking.
- PDF engine performs in-memory encryption, decryption, and encryption metadata inspection using `pikepdf`.
- Vault engine implements the `.tceo` binary container format with PBKDF2 key derivation, AES encryption, checksum validation, header scrambling, noise interleaving, zlib compression, and optional hint storage.

**Section sources**
- [encrypt.js:200-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L200-L428)
- [router.py:41-120](file://backend/tools/documents/pdf_tools/encrypt/router.py#L41-L120)
- [engine.py:18-115](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L115)
- [vault_engine.py:60-180](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L60-L180)

## Architecture Overview
The request flow connects browser interactions to server-side processing and returns downloadable results or JSON inspection data.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend UI<br/>encrypt.js"
    participant API as "FastAPI Router<br/>router.py"
    participant ENG as "PDF Engine<br/>engine.py"
    participant VAULT as "Vault Engine<br/>vault_engine.py"

    User->>FE: Select PDF and fill settings
    FE->>API: POST /pdf/encrypt OR /pdf/decrypt
    API->>ENG: Call encrypt_pdf() or decrypt_pdf()
    ENG-->>API: Encrypted or decrypted PDF bytes
    API-->>FE: application/pdf response
    FE-->>User: Download unlocked or encrypted PDF

    User->>FE: Select .tceo file
    FE->>API: POST /pdf/vault-unlock
    API->>VAULT: Call unlock_vault_pdf()
    VAULT-->>API: Recovered PDF bytes
    API-->>FE: application/pdf response
    FE-->>User: Download recovered PDF
```

**Diagram sources**
- [encrypt.js:200-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L200-L428)
- [router.py:41-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L41-L207)
- [engine.py:18-115](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L115)
- [vault_engine.py:120-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L120-L274)

## Detailed Component Analysis

### Frontend Interface
The frontend provides:
- A drop zone thumbnail preview for PDFs and `.tceo` files.
- Mode tabs: Encrypt PDF, Decrypt PDF, ToolCEO Vault.
- Password fields with visibility toggles.
- An advanced section for owner password and permission controls.
- Encryption level selection between 128-bit and 256-bit.
- Vault mode for locking into `.tceo` or unlocking `.tceo` containers.
- Output filename inputs and submit buttons per mode.

Key behaviors:
- When a PDF is picked, the UI inspects it and shows whether it is encrypted, unlocked, or a `.tceo` vault.
- The Encrypt tab asks for a user password, confirmation, optional owner password, permission checkboxes, and encryption level.
- The Decrypt tab asks for a password when the document is encrypted; it disables submission if the document is not encrypted.
- The Vault tab switches behavior depending on whether a standard PDF or a `.tceo` file is selected.

**Section sources**
- [encrypt.js:200-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L200-L428)
- [encrypt.css:200-500](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.css#L200-L500)

#### Permissions Matrix
The frontend permission controls map directly to backend parameters:
- Allow Printing → `allow_printing`
- Allow Copying → `allow_copying`
- Allow Editing → `allow_editing`
- Allow Annotations → `allow_annotations`
- Allow Forms → `allow_forms`

These are sent to the backend only in encryption mode. They define what actions downstream PDF viewers may allow when opening the protected document.

**Section sources**
- [encrypt.js:200-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L200-L428)
- [router.py:41-120](file://backend/tools/documents/pdf_tools/encrypt/router.py#L41-L120)
- [engine.py:18-60](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L60)

### Backend Processing Parameters
The FastAPI router defines these primary endpoints:
- `POST /pdf/encrypt`: Encrypts a PDF with user password, optional owner password, encryption level, and permission flags.
- `POST /pdf/decrypt`: Unlocks a password-protected PDF.
- `POST /pdf/check-encryption`: Returns encryption metadata.
- `POST /pdf/vault-lock`: Locks a PDF into a `.tceo` container.
- `POST /pdf/vault-unlock`: Recovers a PDF from a `.tceo` container.
- `POST /pdf/vault-check`: Checks whether a file is a `.tceo` container.

Encryption parameters:
| Parameter | Type | Default | Meaning |
|---|---|---|---|
| `user_password` | string | Required | Password required to open or restrict normal access. |
| `owner_password` | string | Optional | Full-access password; falls back to user password when empty. |
| `encryption_level` | string | `"256"` | `"256"` selects R=6; other values select R=4. |
| `allow_printing` | boolean | `True` | Allows low- and high-resolution printing. |
| `allow_copying` | boolean | `False` | Allows content extraction. |
| `allow_editing` | boolean | `False` | Allows assembly and other modifications. |
| `allow_annotations` | boolean | `False` | Allows annotation changes. |
| `allow_forms` | boolean | `False` | Allows form filling. |

Decryption parameters:
| Parameter | Type | Default | Meaning |
|---|---|---|---|
| `password` | string | Required | Current password used to unlock the PDF. |

Vault parameters:
| Endpoint | Parameter | Default | Meaning |
|---|---|---|---|
| `/pdf/vault-lock` | `password` | Required | Master password for the `.tceo` container. |
| `/pdf/vault-lock` | `hint` | Optional | Encrypted password hint stored inside the vault. |
| `/pdf/vault-unlock` | `password` | Required | Master password to recover the wrapped PDF. |

**Section sources**
- [router.py:41-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L41-L207)

### Security Features

#### Password Protection
- Standard PDF encryption uses `pikepdf`. Opening an already encrypted PDF without a password raises a password error.
- During encryption, if no owner password is provided, the system uses the user password as the owner password.
- Decryption validates that the document is encrypted, attempts to open it with the supplied password, and returns a clear incorrect-password error when authentication fails.

#### Permission Restrictions
Permissions are applied through `pikepdf.Permissions`:
- Printing is mapped to both low-resolution and high-resolution print permissions.
- Copying maps to extraction permission.
- Editing maps to assembly and other modification permissions.
- Annotations map to annotation modification permission.
- Forms map to form modification permission.

When inspecting an existing encrypted PDF without the user password, the backend parses raw PDF markers to infer printing, copying, editing, annotations, and forms flags where possible.

#### Encryption Standards
Standard PDF encryption modes:
- `encryption_level = "256"` maps to `R=6`, which corresponds to modern AES-based PDF encryption.
- Other values map to `R=4`, corresponding to RC4/AES-128 legacy PDF encryption.

Inspection logic determines reported encryption level based on `R` value and bit length, defaulting to `"256"` when newer indicators are present.

#### ToolCEO Vault Security Model
The `.tceo` container adds stronger protection around the PDF:
- Minimum password length is enforced.
- Pre-existing PDF-level encryption is removed before wrapping.
- The original PDF header is scrambled.
- Noise bytes are deterministically interleaved using a seeded random generator.
- The payload is compressed with zlib at maximum compression level.
- Key derivation uses PBKDF2 with SHA-256 and 600,000 iterations.
- Payload encryption uses AES-CBC with PKCS7 padding.
- An optional encrypted hint can be stored inside the container.
- Integrity is verified using a trailing SHA-256 checksum over the container header and payload.

Note: The documentation UI text mentions authenticated encryption, while the implementation uses AES-CBC with a separate SHA-256 checksum. Consumers should treat the implementation’s documented behavior as authoritative.

**Section sources**
- [engine.py:18-115](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L115)
- [engine.py:117-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L117-L229)
- [vault_engine.py:60-180](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L60-L180)
- [vault_engine.py:180-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L180-L274)
- [encrypt.js:200-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L200-L428)

### Data Flows

#### Encrypt Flow
```mermaid
flowchart TD
  Start(["Start"]) --> ReadFile["Read uploaded PDF bytes"]
  ReadFile --> ValidateOpen["Try opening PDF without password"]
  ValidateOpen --> OpenOK{"Opened successfully?"}
  OpenOK -->|No| ErrProtected["Return incorrect_password"]
  OpenOK -->|Yes| BuildPerms["Build permission matrix"]
  BuildPerms --> ChooseR["Choose R value from encryption_level"]
  ChooseR --> ApplyEncryption["Apply pikepdf.Encryption"]
  ApplyEncryption --> SaveBuffer["Save encrypted PDF to memory buffer"]
  SaveBuffer --> ReturnPDF["Return encrypted PDF download"]
```

**Diagram sources**
- [engine.py:18-60](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L60)
- [router.py:41-120](file://backend/tools/documents/pdf_tools/encrypt/router.py#L41-L120)

#### Decrypt Flow
```mermaid
flowchart TD
  Start(["Start"]) --> CheckEnc["Open without password to check encryption"]
  CheckEnc --> IsEnc{"Is encrypted?"}
  IsEnc -->|No| NotEncrypted["Return not_encrypted"]
  IsEnc -->|Yes| TryPassword["Open with provided password"]
  TryPassword --> PasswordOK{"Password correct?"}
  PasswordOK -->|No| WrongPass["Return incorrect_password"]
  PasswordOK -->|Yes| SaveUnlocked["Save decrypted PDF"]
  SaveUnlocked --> ReturnUnlocked["Return unlocked PDF download"]
```

**Diagram sources**
- [engine.py:62-115](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L62-L115)
- [router.py:122-170](file://backend/tools/documents/pdf_tools/encrypt/router.py#L122-L170)

#### Vault Unlock Flow
```mermaid
flowchart TD
  Start(["Start"]) --> ValidateMagic["Check magic header and minimum size"]
  ValidateMagic --> ValidMagic{"Valid .tceo?"}
  ValidMagic -->|No| InvalidTceo["Return not_tceo_file"]
  ValidMagic --> VerifyChecksum["Verify SHA-256 checksum"]
  VerifyChecksum --> ChecksumOK{"Checksum valid?"}
  ChecksumOK -->|No| Tampered["Return wrong_password"]
  ChecksumOK --> DeriveKey["Derive key with PBKDF2-SHA256"]
  DeriveKey --> DecryptPayload["AES-CBC decrypt payload"]
  DecryptPayload --> Decompress["zlib decompress"]
  Decompress --> RemoveNoise["Remove deterministic noise bytes"]
  RemoveNoise --> RestoreHeader["Restore PDF header"]
  RestoreHeader --> ReturnPDF["Return recovered PDF"]
```

**Diagram sources**
- [vault_engine.py:180-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L180-L274)

### Error Handling

#### Error Classification
The backend converts exceptions into structured JSON errors:
- `incorrect_password`: Wrong password during decryption or vault unlock.
- `not_encrypted`: Attempted decryption on an unencrypted PDF.
- `invalid_file`: File is not a valid PDF document.
- `password_too_short`: Vault password below minimum length.
- `invalid_pdf`: PDF could not be read or validated.
- `not_tceo_file`: File is not a valid `.tceo` container.
- `wrong_password`: Generic wrong-password result for vault operations.
- `server_error`: Unexpected server-side failure.

Frontend displays errors in field-specific error areas and notifications.

#### Common Failure Points
- Opening an already encrypted PDF during encryption without a password.
- Supplying an incorrect password to decrypt or unlock.
- Providing an invalid or corrupted file.
- Using a password shorter than four characters for vault locking.
- Attempting to process a tampered `.tceo` container.

**Section sources**
- [router.py:15-40](file://backend/tools/documents/pdf_tools/encrypt/router.py#L15-L40)
- [router.py:41-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L41-L207)
- [engine.py:18-115](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L115)
- [vault_engine.py:120-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L120-L274)

## Dependency Analysis
The PDF Encrypt/Decrypt feature has clear layering:

```mermaid
graph LR
  FE["encrypt.js"] --> API["router.py"]
  FE --> CSS["encrypt.css"]
  API --> ENG["engine.py"]
  API --> VAULT["vault_engine.py"]
  ENG --> PDK["pikepdf"]
  VAULT --> PDK
  VAULT --> CRYPTO["cryptography"]
```

Coupling characteristics:
- The frontend depends only on the router’s HTTP interface.
- The router depends on the engine and vault engine but isolates them behind typed endpoints.
- The vault engine has additional dependencies for cryptographic primitives and binary serialization.
- Both engine and vault engine depend on `pikepdf`; the vault engine also depends on `cryptography`.

Potential risks:
- If `pikepdf` behavior changes, encryption inspection and permission mapping may need updates.
- Vault format versioning is explicit (`VERSION_BYTE`), so future upgrades should preserve backward compatibility or clearly reject unsupported versions.

**Section sources**
- [router.py:1-40](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L40)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L30)
- [vault_engine.py:1-30](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L30)

## Performance Considerations
- All PDF operations run in memory using `BytesIO`, avoiding temporary disk writes.
- Encryption and decryption copy buffers through `io.BytesIO`, which is efficient for typical document sizes but may increase memory usage for very large PDFs.
- Vault locking applies zlib compression at maximum compression level, increasing CPU cost but reducing payload size.
- Vault unlocking performs PBKDF2 with 600,000 iterations, intentionally slowing brute-force attacks at the cost of unlock latency.
- For batch workflows, avoid repeatedly re-encrypting already encrypted documents unless permission or algorithm changes are required.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Incorrect Passwords
Symptoms:
- Decryption fails with a wrong-password error.
- Vault unlock fails even though the file appears valid.

Actions:
- Confirm whether you are using the user password, owner password, or vault master password.
- For standard PDF decryption, use the current password that unlocks the document.
- For `.tceo` unlock, use the vault master password, not the embedded PDF password.
- If the vault reports a checksum mismatch, assume tampering rather than trying many passwords.

**Section sources**
- [engine.py:62-115](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L62-L115)
- [vault_engine.py:180-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L180-L274)
- [router.py:15-40](file://backend/tools/documents/pdf_tools/encrypt/router.py#L15-L40)

### Unsupported or Invalid Files
Symptoms:
- Backend returns `invalid_file` or `invalid_pdf`.
- Vault check indicates the file is not a `.tceo` container.

Actions:
- Ensure the input is a valid PDF for standard encryption or decryption.
- Ensure the input is a valid `.tceo` container for vault operations.
- Do not reuse the same endpoint for unrelated file types.

**Section sources**
- [engine.py:18-30](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L30)
- [engine.py:220-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L220-L229)
- [vault_engine.py:120-180](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L120-L180)
- [vault_engine.py:230-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L230-L274)

### Permission Conflicts During Decryption
Symptoms:
- A PDF opens but cannot be edited, copied, or printed.
- The user expects full access but only has restricted access.

Explanation:
- Standard PDF permission restrictions do not prevent decryption; they control allowed operations after opening.
- To edit or modify a restricted PDF, you generally need either:
  - The owner password, or
  - A prior successful decryption operation using the correct password.
- The decrypt endpoint removes password protection from the returned PDF, but it does not override all viewer-enforced policy decisions outside the application.

**Section sources**
- [engine.py:18-115](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L115)
- [engine.py:117-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L117-L229)

### Migration Between Encryption Standards
- Use the encryption level selector to choose between 128-bit and 256-bit PDF encryption.
- Re-encrypting a document changes its internal `R` value and may change how downstream tools interpret permissions.
- Prefer 256-bit encryption for new sensitive documents.
- Legacy systems that expect older PDF encryption standards may require testing with 128-bit mode.

**Section sources**
- [engine.py:18-60](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L60)
- [encrypt.js:200-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L200-L428)

## Conclusion
The PDF Encrypt/Decrypt tool provides:
- A practical frontend for setting user and owner passwords, selecting permissions, and choosing encryption strength.
- Backend processing that maps UI controls to `pikepdf` encryption and permission matrices.
- A high-security `.tceo` vault format for storing PDFs with strong key derivation, integrity verification, and optional encrypted hints.
- Clear error classification for incorrect passwords, invalid files, unsupported formats, and vault integrity failures.

For enterprise use, prefer:
- 256-bit PDF encryption for standard protection.
- `.tceo` vaults for long-term secure storage.
- Strong, unique vault passwords.
- Centralized credential management and audit logging outside this module.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Practical Examples

#### Protect Sensitive Financial Documents
Recommended settings:
- User password: strong, unique passphrase.
- Owner password: different strong passphrase when full administrative access is required.
- Encryption level: 256-bit.
- Permissions:
  - Allow Printing: enabled if recipients must print.
  - Allow Copying: disabled.
  - Allow Editing: disabled.
  - Allow Annotations: disabled.
  - Allow Forms: disabled unless form completion is required.

This produces a restrictive PDF suitable for distribution while preserving read-only access.

**Section sources**
- [encrypt.js:200-428](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L200-L428)
- [router.py:41-120](file://backend/tools/documents/pdf_tools/encrypt/router.py#L41-L120)
- [engine.py:18-60](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L60)

#### Decrypt PDFs for Editing
Use case:
- You have the current password.
- You need to edit, annotate, or convert the PDF.

Steps:
- Open the Decrypt tab.
- Enter the current password.
- Submit to receive an unlocked PDF.

Limitation:
- Removing the PDF password does not restore permissions that were explicitly denied by the owner password.

**Section sources**
- [engine.py:62-115](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L62-L115)
- [router.py:122-170](file://backend/tools/documents/pdf_tools/encrypt/router.py#L122-L170)

#### Manage Password-Protected Document Workflows
Recommended workflow:
1. Inspect existing PDFs with `/pdf/check-encryption`.
2. Decide whether to decrypt, re-encrypt with stricter permissions, or move into a `.tceo` vault.
3. For long-term archival, lock into `.tceo` with a strong master password and optionally an encrypted hint.
4. Store vault passwords in a secure credential store outside the application.

**Section sources**
- [router.py:172-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L172-L207)
- [vault_engine.py:120-274](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L120-L274)

### Security Considerations
- Password complexity:
  - Enforce strong passwords at the application or organizational policy level.
  - Vault locking enforces a minimum length of four characters; production deployments should require stronger passwords.
- Credential storage:
  - Do not log passwords or return them in responses.
  - Use a secure vault or secrets manager for any automated workflows.
- Compliance:
  - Treat `.tceo` files as sensitive artifacts because they contain encrypted PDF payloads and integrity metadata.
  - Audit who can generate, unlock, or inspect vault containers.
- Recovery limitations:
  - There is no built-in password recovery mechanism.
  - Lost vault passwords effectively make the contained PDF unrecoverable.
  - PDF permission restrictions cannot be bypassed without the appropriate owner password or a legitimate decryption operation.

**Section sources**
- [vault_engine.py:120-180](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L120-L180)
- [router.py:15-40](file://backend/tools/documents/pdf_tools/encrypt/router.py#L15-L40)
- [engine.py:18-115](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L18-L115)