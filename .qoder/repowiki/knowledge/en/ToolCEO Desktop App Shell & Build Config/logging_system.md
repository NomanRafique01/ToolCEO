## What is used

The repository has **no dedicated logging framework** (no winston, pino, bunyan, log4js, or similar). Logging is split across two independent channels:

1. **Electron / Node side** — direct calls to `console.log`, `console.warn`, and `console.error`. The launcher (`start.js`) spawns Electron with `stdio: 'inherit'` at the shell level; in packaged mode Electron itself spawns the Python backend with `stdio: 'ignore'`, so backend stdout/stderr are consumed by the renderer only through the SSE progress channel rather than flowing into the terminal.
2. **Python backend** — Python's built-in `logging` module via `logging.getLogger(__name__)`. There is no centralized logger configuration file; each tool/engine router module creates its own logger.

There is no shared logger utility, no global log-level policy, no structured JSON formatter, and no external sink (file, syslog, remote collector).

## Key files

- `electron/main.js` — primary source of `console.*` calls in the main process (file association, backend lifecycle, extraction workers, history, firewall pre-authorisation).
- `frontend/scripts/dropzone.js`, `favourites.js`, `searchEngine.js`, `vaultFileHandler.js`, `recentWidget.js`, `recent.js` — renderer-side console usage.
- Backend engine/router modules under `backend/tools/**/engine.py`, `router.py`, and `routers/sse_progress.py` — each uses `logging.getLogger(__name__)`.
- `backend/main_backend.py` — Python Uvicorn entrypoint (no explicit root logger config visible).

## Architecture and conventions

### Electron side

- All console calls use a **bracketed tag prefix** as an ad-hoc component name, e.g. `[main]`, `[tceo-assoc]`, `[extract]`, `[backend]`, `[backend:err]`. This is the only consistent convention across the codebase for distinguishing origins of console output.
- Severity is chosen informally: `console.error` for failures that should surface visibly, `console.warn` for non-fatal recoverable issues, `console.log` for general diagnostics.
- No centralization point exists. Errors are not caught and re-emitted through a shared function; callers invoke `console.error` directly at the site of failure.
- In dev mode, `spawn` is called with `--host 127.0.0.1` and passes `['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(BACKEND_PORT)]`; in packaged mode the backend exe is spawned with empty args and `stdio: 'ignore'`, plus a pre-created Windows `netsh advfirewall firewall add rule` entry for `ToolCEO Backend`.

### Python backend

- Every engine/router module follows the same pattern:
  ```python
  import logging
  _log = logging.getLogger(__name__)
  ```
  This is observed consistently across `webp_convertor`, `svg_convertor`, `png_convertor`, `jpg_convertor`, `image_compressor`, `pdf_epub_engine`, `calibre_engine`, all PDF convertors (`images_pdf`, `pdf_excel`, `pdf_html`, `pdf_images`, `pdf_ppt`, `pdf_txt`, `pdf_word`), `csv_convertor`, `txt_convertor`, `pptx_convertor`, `xlsx_convertor`, `docx_convertor`, `odt_convertor`, `archives`, documents routers, ebooks router, pdf_tools compressor, and `routers/sse_progress.py`.
- The router `sse_progress.py` additionally calls `.exception(...)` on the module logger (line 83: `download_result(%s) failed`).
- There is no root logger configuration, no handler attachment, no level set — so by default these logs go to stderr with Python's default `WARNING`+ threshold unless the caller configures it.
- Test scripts under `backend/tools/ebooks/utils/tests/` bypass the module logger entirely and use bare `print()` for human-readable test output.

## Conventions and constraints

- **Observed convention:** Tag every console message with a bracketed component name (`[ComponentName] ...`) so the origin is identifiable in mixed stdout/stderr streams. This is enforced only by developer habit, not by lint rules.
- **Observed convention:** Python backend modules create `_log = logging.getLogger(__name__)` at module top level rather than calling `logging.info/warning/error` directly. Again, this is a pattern present across virtually every engine but not enforced by any linter or base class.
- **No global log level management:** Neither the Electron entrypoint nor the Python backend sets a root logger level or attaches handlers. Log verbosity is controlled by the host environment (terminal) and Python's default WARNING threshold.
- **No structured logging:** Logs are plain strings; there is no common schema, no request IDs, no correlation fields, and no JSON serialization.
- **No file sink:** Nothing writes logs to disk from either side. The Electron launcher inherits stdio at the shell level in dev; the renderer captures backend stdio via pipes and echoes them as SSE events rather than persisting them.