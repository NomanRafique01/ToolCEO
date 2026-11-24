## What is used

The repository has **no dedicated logging framework** (no winston, pino, bunyan, log4js, or similar). Logging is split across two independent channels:

1. **Electron / Node side** — direct calls to `console.log`, `console.warn`, `console.error`, and `console.info`. The launcher (`start.js`) spawns Electron with `stdio: 'inherit'`, so all console output flows straight through to the terminal.
2. **Python backend** — Python's built-in `logging` module via `logging.getLogger(__name__)`. There is no centralized logger configuration file; each tool/engine module creates its own logger.

There is no shared logger utility, no log-level policy, no structured JSON formatter, and no external sink (file, syslog, remote collector).

## Key files

- `electron/main.js` — primary source of `console.*` calls in the main process (file association, backend lifecycle, extraction workers, history).
- `start.js` — launches Electron with `stdio: 'inherit'`; also emits `[start]` branded-console messages.
- `frontend/scripts/*.js` — renderer-side console usage (e.g. `mobileTransferModal.js`, `recent.js`, `recentWidget.js`, `searchEngine.js`, `vaultFileHandler.js`).
- Backend engine/router modules under `backend/tools/**/engine.py` and `backend/routers/sse_progress.py` — each uses `logging.getLogger(__name__)`.

## Architecture and conventions

### Electron side

- All console calls use a **bracketed tag prefix** as an ad-hoc component name, e.g. `[ToolCEO]`, `[tceo-assoc]`, `[extract]`, `[backend]`, `[mobile-transfer]`, `[recentWidget]`, `[VaultFileHandler]`, `[SearchEngine]`. This is the only consistent convention across the codebase for distinguishing origins of console output.
- Severity is chosen informally: `console.error` for failures that should surface visibly, `console.warn` for non-fatal recoverable issues, `console.info` for informational startup/progress lines, `console.log` for general diagnostics.
- No centralization point exists. Errors are not caught and re-emitted through a shared function; callers invoke `console.error` directly at the site of failure.

### Python backend

- Every engine/router module follows the same pattern:
  ```python
  import logging
  _log = logging.getLogger(__name__)
  ```
  This is observed consistently across `webp_convertor`, `svg_convertor`, `png_convertor`, `jpg_convertor`, `image_compressor`, `pdf_epub_engine`, `calibre_engine`, `router`, `xlsx_convertor`, `txt_convertor`, `pptx_convertor`, `csv_convertor`, `docx_convertor`, `odt_convertor`, `pdf_tools/compressor`, and multiple pdf convertors.
- The router `sse_progress.py` additionally calls `.exception(...)` on the module logger.
- There is no root logger configuration, no handler attachment, no level set — so by default these logs go to stderr with Python's default `WARNING`+ threshold unless the caller configures it.
- Test scripts under `backend/tools/ebooks/utils/tests/` bypass the module logger entirely and use bare `print()` for human-readable test output.

## Conventions and constraints

- **Observed convention:** Tag every console message with a bracketed component name (`[ComponentName] ...`) so the origin is identifiable in mixed stdout/stderr streams. This is enforced only by developer habit, not by lint rules.
- **Observed convention:** Python backend modules create `_log = logging.getLogger(__name__)` at module top level rather than calling `logging.info/warning/error` directly. Again, this is a pattern present across virtually every engine but not enforced by any linter or base class.
- **No global log level management:** Neither the Electron entrypoint nor the Python backend sets a root logger level or attaches handlers. Log verbosity is controlled by the host environment (terminal) and Python's default WARNING threshold.
- **No structured logging:** Logs are plain strings; there is no common schema, no request IDs, no correlation fields, and no JSON serialization.
- **No file sink:** Nothing writes logs to disk from either side. The Electron launcher inherits stdio; Python defaults to stderr.