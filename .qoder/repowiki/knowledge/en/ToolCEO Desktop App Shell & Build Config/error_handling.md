## Overview

ToolCEO is an Electron desktop app with a Python FastAPI backend. Error handling is split across three layers:

1. **Backend (Python/FastAPI)** — structured job state machine + `HTTPException` / `JSONResponse` for API errors.
2. **Electron main process (Node.js)** — per-operation `try/catch` blocks that swallow failures silently during installer/shortcut plumbing, plus IPC error forwarding to the renderer.
3. **Renderer (vanilla JS)** — centralized notification store (`notificationStore.js`) for user-facing messages; network/tool failures are surfaced as `warning`/`error` notifications.

There is no centralized error-class hierarchy or global exception handler on either side; errors are propagated by returning typed responses and by mutating a shared in-memory `Job` record.

## Backend: Job-State Machine + FastAPI Responses

### Core types (`backend/jobs.py`)

The `Job` dataclass is the single source of truth for every background task:

```python
@dataclass
class Job:
    id: str
    state: str = "pending"  # "pending" | "running" | "done" | "error"
    progress: int = 0        # 0–100
    result: Optional[bytes] = None
    filename: Optional[str] = None
    media_type: Optional[str] = None
    destination_dir: Optional[str] = None
    error: Optional[str] = None
    created_at: float
    updated_at: float
    cancel_event: threading.Event
    cancelled: bool
```

State transitions happen through explicit helpers (`set_progress`, `set_done`, `set_error`, `set_cancelled`); there is no custom exception type. Validation errors inside engines raise `ValueError` (e.g. `converters/pdf_engine.py` raises `ValueError("Incorrect password – cannot decrypt PDF.")`) which router workers catch and funnel into `job_store.set_error(job_id, str(exc))`.

A daemon thread (`_progress_monitor`) auto-advances stuck jobs from 1% → 94% every 0.75s so the UI ring never freezes during long native subprocess calls.

### Router-layer convention

Every tool router follows the same shape:

- Validate inputs synchronously → return `JSONResponse({"detail": ...}, status_code=422)` for bad requests.
- Create a job via `job_store.create_job()`.
- Submit a worker function `_run_*_job` to `job_executor` (thread pool).
- The worker wraps its body in `try/except ValueError` + `except Exception`, calling `job_store.set_error(job_id, message)` on failure.
- Success calls `job_store.set_done(job_id, bytes_result, filename, media_type)`.

Examples: `tools/images/image_compressor/router.py`, `tools/documents/pdf_convertor/images_pdf/router.py`.

### HTTP-level errors

- `FastAPI`'s default 4xx/5xx handlers are used for routing/validation mismatches.
- `HTTPException(status_code=422, detail=...)` is raised explicitly for missing files or invalid mode values (e.g. `images_pdf/router.py`).
- `download_result` in `routers/sse_progress.py` re-raises `HTTPException` but catches all other exceptions, logs them via `logging.getLogger(__name__).exception(...)`, and converts them to `HTTPException(500, f"Download error: {exc}")`.

### Process-level exception filtering

`backend/main.py` installs a custom asyncio loop exception handler that suppresses known noisy connection-loss events (`ConnectionResetError`, `ConnectionAbortedError`, WinError 10053/10054) and forwards everything else to the original handler. It also monkey-patches `_ProactorBasePipeTransport._call_connection_lost` on Windows to avoid crashes when pipes close unexpectedly.

### SSE progress stream

`routers/sse_progress.py` streams `{state, progress, error?, filename?, media_type?}` over `text/event-stream`. When `state == "error"`, the `error` field carries the string stored by `set_error`; the frontend reads this to render the failure banner.

## Electron Main Process

`electron/main.js` uses local `try/catch` blocks around platform-specific setup code (Squirrel install/uninstall shortcuts, `app.setAppUserModelId`, file association registration). Failures are swallowed with `catch (_) {}` because these are bootstrapping operations whose success is not fatal to the app. There is no global `process.on('uncaughtException')` or `unhandledRejection` handler.

## Renderer Layer

### Notification store (`frontend/scripts/notificationStore.js`)

All user-facing messages go through `pushNotification({ type, message, detail, autoDismiss })` where `type ∈ {'success','warning','error','info','progress'}`. Rules enforced by the store:

- Duplicate `(type, message)` pairs refresh the existing item's timestamp instead of creating a new pill.
- Non-progress notifications auto-dismiss after 6 seconds; `error` notifications persist until manually dismissed unless `autoDismiss: true` is passed (then 10s).
- Notifications are suppressed during tool-file restore for `warning`/`info` types (`allowDuringRestore` flag bypasses this).
- A persistent history of up to 50 items is kept in memory.

Consumers call it directly (e.g. `dropzone.js` shows `'Invalid File Format. Please select a valid PDF file.'` as a `warning`), or indirectly via `showNoToolWarning` / `showInvalidPdfWarning` helpers.

### Tool execution flow

Tool scripts call the backend, then poll `/api/progress/{job_id}` via SSE. On `state === 'error'`, they display a generic failure message (e.g. `'_showError(zone, 'Processing failed. Please try again.')'` in `dropzone.js`). Network failures in mobile-job mirroring are silently dropped via `.catch(() => {})`.

### Bootstrap resilience

Entry point `frontend/scripts/main.js` pre-warms Fuse.js search with `try { initSearchEngine(); } catch (_) {}` so a failing search index does not prevent the rest of the UI from loading. Similar patterns appear in `about.js`, `favourites.js`, and `headerSearch.js`.

## Conventions Observed

- **Background work is never synchronous** at the API layer: routers always enqueue a job and return `202 Accepted` with a `job_id`; completion/error is read back via SSE.
- **Errors in worker functions are normalized** to strings via `job_store.set_error(job_id, str(exc))`; engines should raise `ValueError` for domain validation and let the outer `except Exception` catch infrastructure errors.
- **Client-side errors are surfaced through `notificationStore.pushNotification`** rather than `alert`/`console.error` for user-visible cases.
- **Bootstrapping and non-fatal setup code swallows exceptions** with bare `catch (_) {}` to keep startup resilient.
- **No global error middleware** exists beyond FastAPI's defaults and the asyncio loop handler in `main.py`; each router is responsible for converting its own exceptions into `HTTPException`/`JSONResponse` or job-state mutations.