"""
Add Pages to PDF router (tool id: 'add-pages').

Endpoints
---------
POST /api/pdf/add-pages/info
    Synchronous.  Accepts a single PDF (+ optional password) and returns its
    page count and a base64 JPEG thumbnail of the first page.  Used by the
    frontend to populate the file cards in the Add Pages queue.

    Form fields
    -----------
    file      : UploadFile  - the PDF
    password  : str | None  - unlock password for encrypted PDFs

    Response  : { "page_count": int, "thumbnail": "data:image/jpeg;base64,..." }

POST /api/pdf/add-pages/apply
    Async job (202 Accepted + job_id).  Accepts the target PDF, optional
    source PDFs, insert position and blank-page count.  The engine is a
    registered placeholder for the next milestone, so the job completes
    with a friendly "coming soon" error until the implementation lands.

    Form fields
    -----------
    target          : UploadFile           - PDF that receives the new pages
    target_password : str | None
    files[]         : list[UploadFile]     - source PDFs (pages to take)
    passwords[]     : JSON list of str     - per-source passwords
    pages[]         : JSON list of str     - per-source 1-based page numbers ("1-3,5")
    insert_index    : int  (0-based, default: append at end)
    blank_pages     : int  (default 0)
    output_filename : str | None           - default "<target>_with_pages.pdf"

    Response  : { "job_id": "..." } - 202 Accepted
"""

from __future__ import annotations

import json
from typing import List, Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

import jobs as job_store
from job_executor import job_executor
from tools.documents.pdf_tools.add_pages.engine import (
    add_page_numbers,
    add_pages,
    get_pdf_info,
)

router = APIRouter(prefix="/pdf/add-pages", tags=["PDF Add Pages"])
_pool = job_executor


# ---------------------------------------------------------------------------
# Internal helpers (same pattern as merger/router.py)
# ---------------------------------------------------------------------------

async def _read(upload: UploadFile) -> bytes:
    return await upload.read()


def _run_job(job_id: str, fn, *args, filename: str, media_type: str = "application/pdf") -> None:
    try:
        job_store.set_progress(job_id, 10)
        with job_store.smooth_progress(job_id, 10, 95):
            result = fn(*args)
        job_store.set_progress(job_id, 95)
        job_store.set_done(job_id, result, filename, media_type)
    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        job_store.set_error(job_id, f"Unexpected error: {exc}")


def _submit(job_id: str, fn, *args, filename: str, media_type: str = "application/pdf") -> None:
    _pool.submit(_run_job, job_id, fn, *args, filename=filename, media_type=media_type)


def _parse_int(value: Optional[str], default: int = 0) -> int:
    try:
        return int(value) if value is not None else default
    except (TypeError, ValueError):
        return default


# ---------------------------------------------------------------------------
# POST /api/pdf/add-pages/info  -  synchronous preview helper
# ---------------------------------------------------------------------------

@router.post("/info", summary="Return page count + first-page thumbnail for a single PDF")
async def add_pages_info(
    file: UploadFile = File(...),
    password: Optional[str] = Form(None),
):
    """Quick scan of a single PDF (target or source) for the queue UI."""
    raw = await _read(file)
    try:
        info = await run_in_threadpool(get_pdf_info, raw, password or None)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not read PDF: {exc}")
    return JSONResponse(info)


# ---------------------------------------------------------------------------
# POST /api/pdf/add-pages/apply  -  async insertion job
# ---------------------------------------------------------------------------

@router.post("/apply", summary="Insert blank/source pages into a PDF (async job)")
async def apply(
    target: UploadFile = File(...),
    target_password: Optional[str] = Form(None),
    files: List[UploadFile] = File(default=[]),
    passwords: Optional[str] = Form(None),
    pages: Optional[str] = Form(None),
    insert_index: Optional[str] = Form(None),
    blank_pages: Optional[str] = Form(None),
    output_filename: Optional[str] = Form(None),
):
    """Apply the page insertion plan to the target PDF (async job)."""
    # Per-source passwords / page ranges arrive as JSON lists in one form field
    def _json_list(raw: Optional[str]) -> list:
        if not raw:
            return []
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, list) else []
        except (json.JSONDecodeError, TypeError):
            return []

    pwd_list = _json_list(passwords)
    page_list = _json_list(pages)

    # Read everything into memory up-front (offline, local tool)
    raw_target = await _read(target)
    raw_sources = []
    for upload in files:
        raw_sources.append(await _read(upload))

    source_specs = [
        (
            raw,
            (pwd_list[i] if i < len(pwd_list) and pwd_list[i] else None),
            _parse_pages(page_list[i] if i < len(page_list) else None),
        )
        for i, raw in enumerate(raw_sources)
    ]

    base = (output_filename or (target.filename or "document").rsplit(".", 1)[0])
    out_name = f"{base or 'document'}_with_pages"
    if not out_name.lower().endswith(".pdf"):
        out_name += ".pdf"

    idx = _parse_int(insert_index, default=-1)
    blanks = _parse_int(blank_pages, default=0)

    job = job_store.create_job()
    _submit(
        job.id,
        add_pages,
        raw_target,
        target_password or None,
        source_specs,
        idx,
        blanks,
        filename=out_name,
    )
    return JSONResponse({"job_id": job.id}, status_code=202)


@router.post("/number", summary="Add customizable page numbers and header/footer themes to a PDF")
async def number_pages(
    file: UploadFile = File(...),
    number_design: str = Form("plain"),
    hf_theme: str = Form("none"),
    header_text: str = Form(""),
    footer_text: str = Form(""),
    font_family: str = Form("helv"),
    font_size: int = Form(12),
    color: str = Form("#111827"),
    opacity: float = Form(0.95),
    x_pct: float = Form(50.0),
    y_pct: float = Form(94.0),
    start_number: int = Form(1),
    skip_first: bool = Form(False),
    output_filename: Optional[str] = Form(None),
):
    """Apply page numbers and header/footer styling to all pages of a PDF (async job)."""
    raw = await _read(file)
    base = (output_filename or (file.filename or "document").rsplit(".", 1)[0]).strip()
    if base.lower().endswith(".pdf"):
        base = base[:-4]
    out_name = f"{base or 'document'}_numbered.pdf"

    job = job_store.create_job()
    _submit(
        job.id,
        add_page_numbers,
        raw,
        number_design,
        hf_theme,
        header_text,
        footer_text,
        font_family,
        font_size,
        color,
        opacity,
        x_pct,
        y_pct,
        start_number,
        skip_first,
        filename=out_name,
    )
    return JSONResponse({"job_id": job.id}, status_code=202)


def _parse_pages(spec: Optional[str]) -> list:
    """Parse a 1-based page spec like '1-3,5' into a sorted list of 0-based ints."""
    if not spec:
        return []
    out: list = []
    for part in str(spec).split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            try:
                a, b = part.split("-", 1)
                out.extend(range(int(a) - 1, int(b)))
            except ValueError:
                continue
        else:
            try:
                out.append(int(part) - 1)
            except ValueError:
                continue
    return sorted({p for p in out if p >= 0})
