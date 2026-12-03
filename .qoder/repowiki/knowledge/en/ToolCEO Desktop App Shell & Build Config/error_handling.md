## Overview

ToolCEO is an Electron desktop app backed by a Python FastAPI service. Error handling spans three layers, none of which share a centralized error-class hierarchy:

1. **Backend (Python/FastAPI)** — an in-memory `Job` state machine (`pending` | `running` | `done` | `error`) plus FastAPI's default exception-to-HTTP mapping and explicit `HTTPException(422|500)` responses.
2. **Electron main process (Node.js)** — localized `try/catch` blocks around platform bootstrap code with silent failure; no global `uncaughtException`/`unhandledRejection` handler. No mobile-transfer or firewall IPC handlers remain after the mobile capability removal.
3. **Renderer (vanilla JS)** — `notificationStore.js` provides deduplicated, auto-dismissing user-facing notifications of five types (`success`, `warning`, `error`, `info`, `progress`).

## Backend: Job-State Machine + FastAPI Responses

### Core type and store (`backend/jobs.py`)

The single `Job` dataclass carries `state`, `progress` (0–100), `error: Optional[str]`, `result`, plus cancellation plumbing. It is guarded by an `RLock`; a daemon thread `_progress_monitor` increments any `running` job's progress from 1% toward 94% every 0.75s so native subprocess phases never freeze the UI ring.

Mutation helpers are the only way to transition states:
- `set_progress(job_id, pct)` → clamps to 0–100, sets state `running`
- `set_done(job_id, bytes, filename, media_type)` → `done`, progress 100
- `set_error(job_id, message)` → `error` with the stringified exception message
- `set_cancelled` / `cancel_job` → mark cancelled and set `error = "Operation cancelled."`

A context manager `smooth_progress(job_id, start, ceiling, interval=0.35)` drives progress updates for wrapped blocks.

### Router-layer convention

Every tool router under `backend/tools/**/router.py` follows the same shape:

- Validate synchronously → return `JSONResponse({"detail": ...}, status_code=422)` for invalid input.
- Create a job via `job_store.create_job()` (returns a full `Job` instance used throughout this card).
- Submit a worker function to `job_executor`'s thread pool.
- Worker body wraps work in `try/except ValueError` + bare `except Exception`; failures call `job_store.set_error(job_id, str(exc))`. Errors inside engines raise `ValueError` (e.g. `converters/pdf_engine.py` raises `ValueError("Incorrect password – cannot decrypt PDF.")`); infrastructure errors fall through to the outer catch.
- Success calls `job_store.set_done(...)`.

This pattern appears uniformly across all routers (images, documents, ebooks, archives, etc.). Routers do NOT catch exceptions from engine execution themselves — they delegate to `job_executor`, which owns the try/except boundary.

### HTTP-level errors

- Default FastAPI 4xx/5xx behavior handles routing/validation mismatches.
- `HTTPException(status_code=422, detail=...)` is raised explicitly in routers for missing files or invalid parameters.
- `download_result` in `routers/sse_progress.py` catches exceptions during download, logs them via `logging.getLogger(__name__).exception(...)`, and converts to `HTTPException(500, f"Download error: {exc}")`.

### Process-level exception filtering

`backend/main.py` installs a custom asyncio loop `set_exception_handler` that suppresses known noisy connection-loss events (`ConnectionResetError`, `ConnectionAbortedError`, WinError 10053/10054) and forwards everything else to the original handler. It also monkey-patches `_ProactorBasePipeTransport._call_connection_lost` on Windows to avoid crashes when pipes close unexpectedly.

### SSE progress stream

`routers/sse_progress.py` streams `{state, progress, error?, filename?, media_type?}` over `text/event-stream`. When `state == "error"`, the `error` field holds the string stored by `set_error`; the frontend renders a failure banner from it. Cancelled jobs are surfaced identically as `state="error"` with the cancel message.

## Electron Main Process

`electron/main.js` uses local `try/catch` blocks around Squirrel install/uninstall shortcut operations, `app.setAppUserModelId`, file association registration, and similar bootstrapping tasks. Failures are swallowed with `catch (_) {}` because these setup steps are not fatal to startup. There is no global `process.on('uncaughtException')` or `unhandledRejection` handler, and no global window error listener is installed in the snapshot examined.

Post mobile-removal, the Electron process binds strictly to `127.0.0.1` and does not spawn with a `--port` flag; QR/firewall/network IPC handlers have been removed entirely alongside `scripts/mobile*`, `frontend/mobile/`, and the `allow-firewall.bat` script.

## Renderer Layer

### Notification store (`frontend/scripts/notificationStore.js`)

All user-visible messages flow through `pushNotification({ type, message, detail?, autoDismiss?, allowDuringRestore })` where `type ∈ {'success','warning','error','info','progress'}`. Verified rules implemented by the store:

- Duplicate `(type, message)` pairs refresh the existing item's timestamp and move it to front rather than creating a new pill.
- Non-progress notifications auto-dismiss after 6 seconds using per-item timers.
- `error` notifications persist until manually dismissed unless `autoDismiss === true` is passed, in which case they auto-dismiss after ~10 seconds.
- Notifications are suppressed during tool-file restore for `warning`/`info` types (the `allowDuringRestore` flag can bypass this suppression).
- In-memory display list is truncated at 50 items; persistent history retains up to 50 entries indefinitely.
- All subscription callbacks are invoked within their own `try/catch` so one consumer's failure cannot poison the whole notification pipeline.

Consumers call the store directly (e.g. `dropzone.js` surfaces `'Invalid File Format...'` as a `warning`) or via helpers like `showNoToolWarning` / `showInvalidPdfWarning`.

### Tool execution flow

UI scripts launch a backend job via SSE and poll `/api/progress/{job_id}`. On `state === 'error'`, they render a generic failure banner (e.g. `'_showError(zone, "Processing failed. Please try again.")'` in `dropzone.js`). Network failures in remaining background workers are dropped silently via `.catch(() => {})`.

### Bootstrap resilience

Entry point `frontend/scripts/main.js` pre-warms Fuse.js search with `try { initSearchEngine(); } catch (_) {}` so a corrupt index cannot prevent the rest of the UI from loading. The same pattern is used in `about.js`, `favourites.js`, and `headerSearch.js` to isolate non-fatal initialization code.

## Conventions Observed

- Background tool work is always asynchronous at the API layer: routers enqueue a job and return immediately; completion/error is read back via SSE.
- Engine validation errors are represented as `ValueError`; infrastructure/runtime errors are caught by the outer `except Exception` wrapper. Errors propagate outward solely through mutation of the shared `Job.error` field, not via propagated Python exceptions.
- Client-side failures go through `notificationStore.pushNotification` instead of `alert`/`console.error` for anything visible to users.
- Bootstrapping and non-fatal setup code swallows exceptions with bare `catch (_) {}` to keep startup resilient.
- There is no framework-level error middleware beyond FastAPI's defaults and the asyncio loop handler in `backend/main.py`; each router owns the conversion of its own exceptions into `HTTPException`/`JSONResponse` or `job_store.set_error` calls.