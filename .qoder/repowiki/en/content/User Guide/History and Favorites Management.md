# History and Favorites Management

<cite>
**Referenced Files in This Document**
- [database.js](file://electron/database.js)
- [main.js](file://electron/main.js)
- [historyTracker.js](file://frontend/scripts/historyTracker.js)
- [favourites.js](file://frontend/scripts/favourites.js)
- [dropzone.js](file://frontend/scripts/dropzone.js)
- [navigation.js](file://frontend/scripts/navigation.js)
- [toolstate.js](file://frontend/scripts/toolstate.js)
- [modules.js](file://frontend/scripts/modules.js)
- [modulelock.js](file://frontend/scripts/modulelock.js)
- [main.py](file://backend/main.py)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure for History and Favorites](#project-structure-for-history-and-favorites)
3. [Conversion History System](#conversion-history-system)
4. [Favorites System](#favorites-system)
5. [SQLite Database Schema](#sqlite-database-schema)
6. [Architecture Overview](#architecture-overview)
7. [Detailed Component Analysis](#detailed-component-analysis)
8. [Dependency Analysis](#dependency-analysis)
9. [Performance Considerations](#performance-considerations)
10. [Troubleshooting Guide](#troubleshooting-guide)
11. [Conclusion](#conclusion)

## Introduction
This document explains ToolCEO’s history and favorites systems:

- **Conversion history** records every successful file operation with metadata such as original filename, input format, output filename, output format, output path, file size, category, timestamp, status, and error message. It is stored in a local SQLite database managed by the Electron main process.
- **Favorites** let users star frequently used tools, store them in `localStorage`, and access them quickly from a dedicated dashboard view.

The system separates responsibilities clearly:
- The **renderer UI** builds conversion metadata and toggles favorites.
- The **Electron main process** owns the SQLite database and handles IPC calls that persist history.
- The **frontend scripts** coordinate tool state, navigation, and rendering.
- The **FastAPI backend** provides conversion endpoints but does not directly manage history or favorites.

## Project Structure for History and Favorites
History and favorites span three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend renderer | Build conversion metadata, toggle favorites, render favorites dashboard | `historyTracker.js`, `favourites.js`, `dropzone.js`, `navigation.js` |
| Electron main process | Initialize SQLite, write conversions, clear history, expose IPC handlers | `database.js`, `main.js` |
| Backend service | Convert files via FastAPI routers; history is not persisted here | `main.py` |

```mermaid
graph TB
  Renderer["Renderer Scripts<br/>historyTracker.js<br/>favourites.js<br/>dropzone.js"]
  MainProcess["Electron Main Process<br/>main.js"]
  Database["SQLite Engine<br/>database.js"]
  Dashboard["Tool Dashboard<br/>navigation.js"]
  Backend["FastAPI Backend<br/>main.py"]

  Renderer --> Dashboard
  Renderer --> MainProcess
  MainProcess --> Database
  Renderer --> Backend
```

**Diagram sources**
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [favourites.js:1-373](file://frontend/scripts/favourites.js#L1-L373)
- [dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [navigation.js:1-100](file://frontend/scripts/navigation.js#L1-L100)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [main.py:1-199](file://backend/main.py#L1-L199)

**Section sources**
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [favourites.js:1-373](file://frontend/scripts/favourites.js#L1-L373)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [main.py:1-199](file://backend/main.py#L1-L199)

## Conversion History System
### What History Tracks
Each conversion record captures:

| Field | Meaning |
|---|---|
| `id` | Auto-increment primary key |
| `original_filename` | Source file name |
| `input_format` | Source extension without leading dot |
| `output_filename` | Saved target file name |
| `output_format` | Target extension without leading dot |
| `output_path` | Full saved file path |
| `file_size_bytes` | Optional output file size |
| `category` | Document, image, audio, video, ebook, archive, or data |
| `converted_at` | Timestamp inserted by SQLite |
| `status` | Usually `success`; can be changed to indicate failure |
| `error_message` | Optional error text |

### How History Is Recorded
History recording is intentionally separated from the conversion logic:

1. A frontend tool prepares conversion metadata using `buildConversionMeta`.
2. The frontend saves the file through an Electron IPC call, optionally passing `conversionMeta`.
3. The Electron main handler receives the save request, writes the file, then persists a history row if `conversionMeta` is present.
4. The database stores the record with normalized formats, default categories, and timestamps.

```mermaid
sequenceDiagram
  participant Tool as "Tool UI"
  participant Dropzone as "dropzone.js"
  participant Tracker as "historyTracker.js"
  participant Main as "electron/main.js"
  participant DB as "database.js"

  Tool->>Dropzone: "Start conversion"
  Dropzone->>Tracker: "buildConversionMeta(opts)"
  Tracker-->>Dropzone: "conversionMeta object"
  Dropzone->>Main: "IPC save-file-dialog or save-to-downloads"
  Main->>Main: "Write file to disk"
  Main->>DB: "addConversion(conversionMeta)"
  DB-->>Main: "Inserted row id"
  Main-->>Tool: "Save result"
```

**Diagram sources**
- [dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [historyTracker.js:86-150](file://frontend/scripts/historyTracker.js#L86-L150)
- [main.js:2048-2172](file://electron/main.js#L2048-L2172)
- [database.js:62-113](file://electron/database.js#L62-L113)

**Section sources**
- [database.js:21-113](file://electron/database.js#L21-L113)
- [main.js:2048-2172](file://electron/main.js#L2048-L2172)
- [historyTracker.js:86-150](file://frontend/scripts/historyTracker.js#L86-L150)

### Building Conversion Metadata
`buildConversionMeta` derives useful fields from limited input:

- It reads the active tool from `toolstate.js`.
- It extracts extensions from filenames.
- It infers input format from source filename, tool ID, or output filename.
- It assigns a category based on output extension, with special handling for archives.
- It returns an object containing `original_filename`, `input_format`, and `category`.

Important behavior:
- If the output is a ZIP archive, it tries to infer whether the archive came from PDF splitting or images before falling back to a generic category.
- If no input format is known, it defaults to the output extension or `file`.
- If no category is provided, it uses the inferred input or output extension mapping.

```mermaid
flowchart TD
  Start["buildConversionMeta(opts)"] --> GetActiveTool["Get active tool"]
  GetActiveTool --> ExtractNames["Extract output filename and extension"]
  ExtractNames --> InferInput["Infer input format from tool, source filename, or tool ID"]
  InferInput --> SetCategory["Set category from extension map"]
  SetCategory --> HandleZip{"Output is ZIP?"}
  HandleZip -->|Yes| InferFromSplitOrImage["Infer input from split PDF or image context"]
  HandleZip -->|No| UseOutputExt["Use output extension for category"]
  InferFromSplitOrImage --> Finalize["Finalize metadata"]
  UseOutputExt --> Finalize
  Finalize --> Return["Return {original_filename, input_format, category}"]
```

**Diagram sources**
- [historyTracker.js:86-150](file://frontend/scripts/historyTracker.js#L86-L150)

**Section sources**
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [toolstate.js:1-100](file://frontend/scripts/toolstate.js#L1-L100)

### Re-running Previous Conversions
The current codebase records history but does not provide a built-in “re-run” API. To re-run a previous conversion:

1. Open the history view or export history data.
2. Identify the relevant record by original filename, input/output formats, category, or timestamp.
3. Navigate to the corresponding tool using its label, ID, or category.
4. Supply the same input file and adjust parameters as needed.
5. Run the conversion again so a new history row is appended.

A future enhancement could add a history item action that pre-populates the selected tool with the previous input and options.

### Analyzing Conversion Results
Current analysis capabilities are primarily manual:

- Sort or filter by timestamp, category, filename, or status.
- Inspect `file_size_bytes` to compare compression or expansion results.
- Use `output_path` to open generated files.
- Use `error_message` when a conversion failed.

A future analytics layer could compute:
- Most-used input and output formats.
- Average file-size change per tool.
- Success rate by category.
- Peak conversion times.

### Exporting History Data
There is no direct export endpoint shown in the analyzed files. However, because history lives in SQLite, it can be exported externally:

- Use a SQLite client to query the `conversions` table.
- Export to CSV, JSON, or another preferred format.
- For application-level exports, add an IPC handler that serializes `getAllConversions()` results.

Recommended export schema:

| Column | Type | Notes |
|---|---|---|
| `id` | integer | Primary key |
| `original_filename` | text | Source file |
| `input_format` | text | Lowercase, no leading dot |
| `output_filename` | text | Target file |
| `output_format` | text | Lowercase, no leading dot |
| `output_path` | text | Filesystem path |
| `file_size_bytes` | integer | Nullable |
| `category` | text | Normalized category |
| `converted_at` | datetime | SQLite timestamp |
| `status` | text | Usually `success` |
| `error_message` | text | Nullable |

**Section sources**
- [database.js:21-113](file://electron/database.js#L21-L113)
- [main.js:2048-2172](file://electron/main.js#L2048-L2172)
- [historyTracker.js:86-150](file://frontend/scripts/historyTracker.js#L86-L150)

## Favorites System
### Purpose
The favorites system lets users mark frequently used tools for quick access. Favorites are stored in browser/local storage under `toolceo_favourites`.

### Core Operations
| Operation | Behavior |
|---|---|
| Add favorite | Pushes tool ID into `toolceo_favourites` |
| Remove favorite | Removes tool ID from the array |
| Check favorite | Tests whether an ID is included |
| Render favorites | Builds a grid of favorited tools |
| Select favorite | Activates the tool in the dashboard drop zone |
| Clear on clean install | Resets favorites when build ID changes |

### Adding and Removing Favorites
Favorites are toggled through `toggleFavouriteById`:

- If the tool requires a locked module, the UI redirects to the modules page instead of adding it immediately.
- Otherwise, it adds or removes the tool ID.
- All star buttons matching the tool ID are synchronized in the DOM.
- In the favorites view, removing a favorite instantly hides its card.

```mermaid
flowchart TD
  Click["User clicks star button"] --> CheckLocked{"Tool requires locked module?"}
  CheckLocked -->|Yes| NavigateModules["Navigate to Modules page"]
  CheckLocked -->|No| Toggle["Toggle tool ID in localStorage"]
  Toggle --> SyncUI["Sync star buttons and aria labels"]
  SyncUI --> FavView{"In favorites view?"}
  FavView -->|Yes| RemoveCard["Remove card from favorites grid"]
  FavView -->|No| End["Done"]
  RemoveCard --> End
```

**Diagram sources**
- [favourites.js:148-220](file://frontend/scripts/favourites.js#L148-L220)

**Section sources**
- [favourites.js:1-373](file://frontend/scripts/favourites.js#L1-L373)

### Accessing Favorites from the Dashboard
The favorites view is rendered by `renderFavourites`:

- It clears the active tool first, so the hero drop zone shows the default state.
- It updates breadcrumb navigation.
- It renders either an empty state or a grid of favorited tools.
- Clicking a favorite card selects the tool and scrolls to the top of the content area.
- Locked tools trigger module installation flow rather than immediate selection.

Navigation wiring connects both `Favorites` and `Favourites` route names to this renderer.

```mermaid
sequenceDiagram
  participant User as "User"
  participant Nav as "navigation.js"
  participant Favs as "favourites.js"
  participant State as "toolstate.js"

  User->>Nav: "Open Favourites route"
  Nav->>Favs: "renderFavourites(container)"
  Favs->>State: "setActiveTool(null)"
  Favs->>Favs: "Render empty state or cards"
  User->>Favs: "Click favorite card"
  Favs->>State: "setActiveTool(selected tool)"
  Favs->>Favs: "Scroll to top"
```

**Diagram sources**
- [navigation.js:1-100](file://frontend/scripts/navigation.js#L1-L100)
- [favourites.js:253-330](file://frontend/scripts/favourites.js#L253-L330)
- [toolstate.js:1-100](file://frontend/scripts/toolstate.js#L1-L100)

**Section sources**
- [navigation.js:1-100](file://frontend/scripts/navigation.js#L1-L100)
- [favourites.js:253-373](file://frontend/scripts/favourites.js#L253-L373)
- [toolstate.js:1-100](file://frontend/scripts/toolstate.js#L1-L100)

### Favorite Data Model
Favorites are represented as:

| Concept | Storage | Description |
|---|---|---|
| Favorite list | `localStorage.toolceo_favourites` | Array of tool IDs |
| Tool metadata | `localStorage.toolceo_favourites_meta` | Map of tool ID to spec |
| Installed build ID | `localStorage.toolceo_installed_build_id` | Used to detect clean installs |
| In-memory registry | `_toolRegistry` | Maps IDs to specs during runtime |

The tool registry includes pre-seeded entries for common PDF, conversion, audio, and compressor tools. New cards can also register themselves dynamically by scraping DOM attributes.

**Section sources**
- [favourites.js:1-147](file://frontend/scripts/favourites.js#L1-L147)
- [favourites.js:221-373](file://frontend/scripts/favourites.js#L221-L373)

## SQLite Database Schema
### Table Definition
The database creates a single `conversions` table:

| Column | Type | Constraint | Default | Notes |
|---|---|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT | — | Unique record identifier |
| `original_filename` | TEXT | NOT NULL | — | Input file name |
| `input_format` | TEXT | NOT NULL | — | Normalized lowercase input extension |
| `output_filename` | TEXT | NOT NULL | — | Output file name |
| `output_format` | TEXT | NOT NULL | — | Normalized lowercase output extension |
| `output_path` | TEXT | NOT NULL | — | Filesystem path where file was saved |
| `file_size_bytes` | INTEGER | nullable | — | Rounded numeric file size |
| `category` | TEXT | NOT NULL | — | Normalized lowercase category |
| `converted_at` | DATETIME | nullable | `CURRENT_TIMESTAMP` | Insertion time |
| `status` | TEXT | nullable | `'success'` | Conversion outcome |
| `error_message` | TEXT | nullable | null | Human-readable error |

### Indexes
An index exists on `converted_at DESC` to optimize recent-conversion queries.

### WAL Mode
The database enables Write-Ahead Logging (`journal_mode = WAL`) for better concurrent read performance and reduced locking issues.

```mermaid
erDiagram
  CONVERSIONS {
    integer id PK
    text original_filename
    text input_format
    text output_filename
    text output_format
    text output_path
    integer file_size_bytes
    text category
    datetime converted_at
    text status
    text error_message
  }
```

**Diagram sources**
- [database.js:21-40](file://electron/database.js#L21-L40)

**Section sources**
- [database.js:1-172](file://electron/database.js#L1-L172)

## Architecture Overview
The history and favorites architecture combines renderer-side helpers with main-process persistence.

```mermaid
graph TB
  subgraph "Frontend"
    HT["historyTracker.js"]
    FAV["favourites.js"]
    DZ["dropzone.js"]
    NAV["navigation.js"]
  end

  subgraph "Electron Main"
    MAIN["main.js"]
    DBMOD["database.js"]
  end

  subgraph "Storage"
    SQLITE["SQLite<br/>toolceo_history.db"]
    LS["localStorage<br/>toolceo_favourites"]
  end

  HT --> DZ
  FAV --> NAV
  DZ --> MAIN
  NAV --> FAV
  MAIN --> DBMOD
  DBMOD --> SQLITE
  FAV --> LS
```

**Diagram sources**
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [favourites.js:1-373](file://frontend/scripts/favourites.js#L1-L373)
- [dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [navigation.js:1-100](file://frontend/scripts/navigation.js#L1-L100)
- [main.js:1904-2172](file://electron/main.js#L1904-L2172)
- [database.js:1-172](file://electron/database.js#L1-L172)

**Section sources**
- [main.js:1904-2172](file://electron/main.js#L1904-L2172)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [favourites.js:1-373](file://frontend/scripts/favourites.js#L1-L373)
- [navigation.js:1-100](file://frontend/scripts/navigation.js#L1-L100)

## Detailed Component Analysis

### History Metadata Builder
`historyTracker.js` is responsible for building conversion metadata. It:

- Reads the active tool.
- Infers input and output formats.
- Assigns categories.
- Provides backward-compatible initialization.

Complexity considerations:
- Extension parsing is linear in filename length.
- Category lookup is constant time via a static map.
- Active tool resolution depends on `toolstate.js`, which should remain lightweight.

Potential improvements:
- Cache inferred tool metadata to avoid repeated active-tool lookups.
- Normalize category values consistently across all tools.
- Provide a validation helper for malformed filenames.

**Section sources**
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [toolstate.js:1-100](file://frontend/scripts/toolstate.js#L1-L100)

### Favorites Manager
`favourites.js` manages:

- LocalStorage-backed favorite arrays.
- Tool registry metadata.
- Star-button click delegation.
- Favorites dashboard rendering.
- Clean-install detection.

Design strengths:
- Event delegation avoids attaching many listeners.
- Graceful fallbacks protect against missing DOM elements or corrupt storage.
- Locked-module checks prevent invalid favorites.

Risks:
- Large numbers of favorites increase `localStorage` serialization cost.
- DOM queries for syncing star buttons use `querySelectorAll`, which scans the full document.

Optimization suggestions:
- Paginate or virtualize large favorites lists.
- Debounce heavy DOM updates.
- Keep the in-memory registry synchronized with storage changes.

**Section sources**
- [favourites.js:1-373](file://frontend/scripts/favourites.js#L1-L373)
- [modulelock.js:1-100](file://frontend/scripts/modulelock.js#L1-L100)
- [modules.js:1-100](file://frontend/scripts/modules.js#L1-L100)

### Database Persistence Layer
`database.js` exposes:

- `initDatabase(app)`
- `addConversion(data)`
- `getAllConversions()`
- `deleteConversion(id)`
- `clearAllConversions()`
- `closeDatabase()`
- `deleteDatabaseFile()`

Key behaviors:
- Database file location is under the app’s user data directory.
- WAL mode improves concurrency.
- Formats and categories are normalized before insert.
- Clearing history resets auto-increment sequence and runs vacuum.

Error handling:
- Missing database throws an error on insert.
- Delete and clear operations return success indicators.
- File deletion catches filesystem errors.

**Section sources**
- [database.js:1-172](file://electron/database.js#L1-L172)

### IPC Integration
`main.js` integrates history into the save workflow:

- Initializes the database at startup.
- Optionally clears existing conversions on startup.
- Handles `save-to-downloads` and `save-file-dialog`.
- Persists conversion records when `conversionMeta` is present.
- Closes the database on shutdown.

```mermaid
sequenceDiagram
  participant Renderer as "Renderer"
  participant IPC as "main.js IPC"
  participant FS as "Filesystem"
  participant DB as "database.js"

  Renderer->>IPC: "save-to-downloads / save-file-dialog"
  IPC->>FS: "Write file"
  IPC->>IPC: "Check conversionMeta"
  IPC->>DB: "addConversion(record)"
  DB-->>IPC: "Row id"
  IPC-->>Renderer: "Success response"
```

**Diagram sources**
- [main.js:2048-2172](file://electron/main.js#L2048-L2172)
- [database.js:62-113](file://electron/database.js#L62-L113)

**Section sources**
- [main.js:1904-2172](file://electron/main.js#L1904-L2172)
- [database.js:62-113](file://electron/database.js#L62-L113)

## Dependency Analysis
The following dependencies connect history and favorites:

| Module | Depends On | Reason |
|---|---|---|
| `historyTracker.js` | `toolstate.js` | Reads active tool metadata |
| `dropzone.js` | `historyTracker.js` | Builds conversion metadata |
| `favourites.js` | `toolstate.js`, `modulelock.js`, `modules.js` | Activates tools, checks locked modules, navigates |
| `navigation.js` | `favourites.js` | Renders favorites dashboard |
| `main.js` | `database.js` | Persists conversion history |
| `database.js` | `better-sqlite3` | SQLite persistence |

```mermaid
graph LR
  ToolState["toolstate.js"] --> HistoryTracker["historyTracker.js"]
  HistoryTracker --> Dropzone["dropzone.js"]
  ToolState --> Favourites["favourites.js"]
  ModuleLock["modulelock.js"] --> Favourites
  Modules["modules.js"] --> Favourites
  Navigation["navigation.js"] --> Favourites
  Main["main.js"] --> Database["database.js"]
```

**Diagram sources**
- [historyTracker.js:1-20](file://frontend/scripts/historyTracker.js#L1-L20)
- [dropzone.js:1-40](file://frontend/scripts/dropzone.js#L1-L40)
- [favourites.js:1-30](file://frontend/scripts/favourites.js#L1-L30)
- [navigation.js:1-50](file://frontend/scripts/navigation.js#L1-L50)
- [main.js:1-40](file://electron/main.js#L1-L40)
- [database.js:1-20](file://electron/database.js#L1-L20)

**Section sources**
- [historyTracker.js:1-20](file://frontend/scripts/historyTracker.js#L1-L20)
- [favourites.js:1-30](file://frontend/scripts/favourites.js#L1-L30)
- [navigation.js:1-50](file://frontend/scripts/navigation.js#L1-L50)
- [main.js:1-40](file://electron/main.js#L1-L40)
- [database.js:1-20](file://electron/database.js#L1-L20)

## Performance Considerations
### Managing Large History Datasets
- Use `converted_at DESC` ordering for recent-history views.
- Avoid loading all rows into the UI at once; paginate or limit results.
- Periodically run `VACUUM` after bulk deletions to reclaim space.
- Consider archiving old history to another file or exporting to CSV.
- Monitor `file_size_bytes` growth over time to detect unusually large outputs.

### Searching Through Past Conversions
Current implementation supports basic retrieval. Recommended search enhancements:

| Search Dimension | Implementation Approach |
|---|---|
| Filename | SQL `LIKE` query on `original_filename` or `output_filename` |
| Format | Exact match on `input_format` or `output_format` |
| Category | Exact match on `category` |
| Date range | Filter by `converted_at` |
| Status | Filter by `status` |
| Size range | Filter by `file_size_bytes` |

### Maintaining Efficient Storage Usage
- Normalize formats and categories consistently.
- Avoid storing unnecessary binary data in history.
- Remove completed or failed records after a retention period.
- Use WAL mode benefits while being mindful of `-wal` and `-shm` files.
- Provide a user-facing “Clear History” action backed by `clearAllConversions()`.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
### History Not Appearing
Possible causes:
- Conversion did not complete successfully.
- No `conversionMeta` was passed to the IPC save handler.
- Database was not initialized.
- File was saved outside the normal IPC save flow.

Checks:
- Confirm `initDatabase(app)` ran.
- Verify IPC handlers receive `conversionMeta`.
- Inspect `addConversion` arguments for normalized formats and category.
- Query the `conversions` table directly.

**Section sources**
- [main.js:1904-2172](file://electron/main.js#L1904-L2172)
- [database.js:62-113](file://electron/database.js#L62-L113)

### Favorites Not Persisting
Possible causes:
- `localStorage` is disabled or quota exceeded.
- Corrupted JSON in `toolceo_favourites` or `toolceo_favourites_meta`.
- Clean-install detection cleared favorites after a build change.

Checks:
- Validate `getFavourites()` returns an array.
- Inspect raw `localStorage` keys.
- Check installed build ID vs stored build ID.
- Recreate favorites after confirming registry entries exist.

**Section sources**
- [favourites.js:28-103](file://frontend/scripts/favourites.js#L28-L103)
- [favourites.js:331-373](file://frontend/scripts/favourites.js#L331-L373)

### SQLite Database Issues
Possible causes:
- Database file locked by another process.
- WAL files corrupted.
- Permissions problem writing to user data directory.
- Manual deletion of database files without restarting the app cleanly.

Remediation:
- Close the application fully.
- Delete `toolceo_history.db`, `-wal`, and `-shm` files.
- Restart the app so `initDatabase` recreates the schema.
- Use `deleteDatabaseFile()` if exposing a cleanup feature.

**Section sources**
- [database.js:114-172](file://electron/database.js#L114-L172)
- [main.js:2947-2953](file://electron/main.js#L2947-L2953)

### Backend Not Involved in History
Important clarification:
- The FastAPI backend handles file conversions.
- History and favorites are frontend/Electron concerns.
- Backend routes do not read or write the history database.

**Section sources**
- [main.py:1-199](file://backend/main.py#L1-L199)

## Conclusion
ToolCEO’s history and favorites systems are designed around clear separation of responsibilities:

- **History** is metadata-driven, SQLite-backed, and attached to successful file saves. It tracks what was converted, how it was transformed, and where the result was stored.
- **Favorites** are lightweight, `localStorage`-backed, and integrated into the dashboard for fast access to preferred tools.
- The **Electron main process** owns persistence, while the **renderer** owns user interaction.
- The **backend** focuses on conversions and does not participate in history or favorites storage.

For long-term maintainability, consider adding:
- Pagination and search APIs for history.
- Export functionality for history data.
- Automatic history cleanup policies.
- A “re-run conversion” workflow driven by history records.
- Indexed searches for favorites and tool metadata.

These enhancements would make ToolCEO’s history and favorites systems more powerful while preserving their current simplicity and privacy-first design.