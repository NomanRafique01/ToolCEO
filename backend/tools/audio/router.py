"""
Audio conversion router — ToolCEO
===================================

Endpoint
--------
POST /api/audio/convert
    Convert an audio file from one format to another using FFmpeg.

    Form fields
    -----------
    file             : UploadFile  – the source audio file
    target_format    : str         – desired output format
                                     (mp3 | wav | flac | aac | ogg | m4a | opus | wma)
    output_filename  : str | None  – desired filename (default: "<stem>.<target>")

    Response
    --------
    202 Accepted  ->  { "job_id": "<uuid>" }
"""

from __future__ import annotations

import logging
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse

import jobs as job_store
from job_executor import job_executor
from tools.audio.engine import (
    cleanup_temp_files,
    convert_audio,
    get_audio_runtime_dir,
    validate_formats,
)

router = APIRouter(prefix="/audio", tags=["Audio"])
_pool  = job_executor
_log   = logging.getLogger(__name__)

_MIME: dict[str, str] = {
    "mp3":  "audio/mpeg",
    "wav":  "audio/wav",
    "flac": "audio/flac",
    "aac":  "audio/aac",
    "ogg":  "audio/ogg",
    "m4a":  "audio/mp4",
    "opus": "audio/opus",
    "wma":  "audio/x-ms-wma",
}


def _run_job(
    job_id: str,
    raw: bytes,
    input_suffix: str,
    target_format: str,
    output_filename: str,
) -> None:
    runtime_root = get_audio_runtime_dir()
    tmp_dir     = Path(tempfile.mkdtemp(prefix="job_", dir=runtime_root))
    input_path  = tmp_dir / f"input.{input_suffix}"
    output_path = tmp_dir / output_filename

    try:
        input_path.write_bytes(raw)
        job_store.set_progress(job_id, 5)

        def _on_progress(pct: int) -> None:
            job_store.set_progress(job_id, max(5, min(95, int(pct))))

        convert_audio(input_path, output_path, target_format, progress_cb=_on_progress)

        if not output_path.exists():
            raise RuntimeError(
                f"FFmpeg completed but output file was not created: {output_path.name}"
            )

        result_bytes = output_path.read_bytes()
        media_type   = _MIME.get(target_format.lower(), "application/octet-stream")
        job_store.set_done(job_id, result_bytes, output_filename, media_type)

    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        _log.exception("Audio conversion job %s failed", job_id)
        job_store.set_error(job_id, f"Conversion error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


@router.post(
    "/convert",
    summary="Convert an audio file to a different format using FFmpeg",
)
async def audio_convert(
    file:            UploadFile    = File(...),
    target_format:   str           = Form(...),
    output_filename: Optional[str] = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "audio"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = ext.lower() if ext else ""
    target_fmt    = target_format.lower().lstrip(".")

    try:
        validate_formats(input_fmt, target_fmt)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = stem or "audio"

    out_name = f"{out_stem}.{target_fmt}"

    job = job_store.create_job()
    _pool.submit(
        _run_job,
        job.id,
        raw,
        input_fmt,
        target_fmt,
        out_name,
    )

    return JSONResponse({"job_id": job.id}, status_code=202)
