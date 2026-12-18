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

POST /api/audio/compress
    Compress a supported audio file in its original container using a 30, 50,
    or 80 percent reduction preset. Returns the same async job shape.
"""

from __future__ import annotations

import json
import logging
import tempfile
import uuid
import zipfile
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response

import jobs as job_store
from job_executor import job_executor
from tools.audio.engine import (
    SUPPORTED_AUDIO_FORMATS,
    SUPPORTED_COMPRESSION_LEVELS,
    canonical_audio_format,
    cleanup_temp_files,
    compress_audio,
    convert_audio,
    extract_audio_peaks,
    export_beat_lab_audio,
    get_audio_runtime_dir,
    normalize_audio_for_preview,
    render_beat_lab_preview,
    trim_audio,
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


def _run_compress_job(
    job_id: str,
    raw: bytes,
    input_suffix: str,
    compression_level: int,
    output_filename: str,
) -> None:
    runtime_root = get_audio_runtime_dir()
    tmp_dir     = Path(tempfile.mkdtemp(prefix="compress_", dir=runtime_root))
    input_path  = tmp_dir / f"input.{input_suffix}"
    output_path = tmp_dir / output_filename

    try:
        input_path.write_bytes(raw)
        job_store.set_progress(job_id, 5)

        def _on_progress(pct: int) -> None:
            job_store.set_progress(job_id, max(5, min(95, int(pct))))

        compress_audio(
            input_path,
            output_path,
            input_suffix,
            compression_level,
            progress_cb=_on_progress,
        )

        if not output_path.exists():
            raise RuntimeError(
                f"FFmpeg completed but output file was not created: {output_path.name}"
            )

        result_bytes = output_path.read_bytes()
        media_type   = _MIME.get(input_suffix.lower(), "application/octet-stream")
        job_store.set_done(job_id, result_bytes, output_filename, media_type)

    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        _log.exception("Audio compression job %s failed", job_id)
        job_store.set_error(job_id, f"Compression error: {exc}")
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
    input_fmt     = canonical_audio_format(ext) if ext else ""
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


_BEAT_LAB_SESSIONS: dict[str, tuple[Path, Path]] = {}


def _cleanup_old_beat_lab_sessions(max_keep: int = 3) -> None:
    while len(_BEAT_LAB_SESSIONS) > max_keep:
        old_sid = next(iter(_BEAT_LAB_SESSIONS))
        old_dir, _ = _BEAT_LAB_SESSIONS.pop(old_sid)
        cleanup_temp_files(old_dir)


@router.delete(
    "/beat-lab/session/{session_id}",
    summary="Clean up a cached Beat Lab preview session",
)
async def audio_beat_lab_delete_session(session_id: str):
    entry = _BEAT_LAB_SESSIONS.pop(session_id, None)
    if entry:
        cleanup_temp_files(entry[0])
    return JSONResponse({"ok": True})


@router.post(
    "/beat-lab/preview",
    summary="Render a short Beat Lab processed preview clip (<= 10s) to WAV",
)
async def audio_beat_lab_preview(
    file:        Optional[UploadFile] = File(None),
    session_id:  Optional[str]        = Form(None),
    params_json: str                  = Form("{}"),
    start_time:  float                = Form(0.0),
    end_time:    Optional[float]      = Form(None),
):
    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    sid = (session_id or "").strip()
    if sid and sid in _BEAT_LAB_SESSIONS:
        _, input_path = _BEAT_LAB_SESSIONS[sid]
        if not input_path.exists():
            _BEAT_LAB_SESSIONS.pop(sid, None)
            sid = ""

    if not sid:
        if file is None:
            raise HTTPException(status_code=422, detail="Audio file or valid session_id is required.")
        raw = await file.read()
        original_name = file.filename or "audio.mp3"
        _, _, ext = original_name.rpartition(".")
        input_fmt = canonical_audio_format(ext) if ext else ""

        if input_fmt not in SUPPORTED_AUDIO_FORMATS:
            raise HTTPException(
                status_code=422,
                detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
            )

        runtime_root = get_audio_runtime_dir()
        tmp_dir = Path(tempfile.mkdtemp(prefix="beatlab_prev_", dir=runtime_root))
        input_path = tmp_dir / f"input.{input_fmt}"
        input_path.write_bytes(raw)
        sid = uuid.uuid4().hex
        _BEAT_LAB_SESSIONS[sid] = (tmp_dir, input_path)
        _cleanup_old_beat_lab_sessions(max_keep=3)

    try:
        preview_bytes = render_beat_lab_preview(
            input_path,
            params,
            start_time=start_time,
            end_time=end_time,
        )
        return Response(
            content=preview_bytes,
            media_type="audio/wav",
            headers={
                "Content-Disposition": 'inline; filename="beatlab_preview.wav"',
                "X-BeatLab-Session": sid,
            },
        )
    except Exception as exc:
        _log.exception("Beat Lab preview failed")
        raise HTTPException(status_code=500, detail=f"Beat Lab preview error: {exc}")


def _run_beat_lab_export_job(
    job_id: str,
    raw: bytes,
    input_suffix: str,
    output_fmt: str,
    params: dict,
    start_time: float,
    end_time: Optional[float],
    output_filename: str,
) -> None:
    runtime_root = get_audio_runtime_dir()
    tmp_dir      = Path(tempfile.mkdtemp(prefix="beatlab_", dir=runtime_root))
    input_path   = tmp_dir / f"input.{input_suffix}"
    output_path  = tmp_dir / output_filename

    try:
        input_path.write_bytes(raw)
        job_store.set_progress(job_id, 5)

        def _on_progress(pct: int) -> None:
            job_store.set_progress(job_id, max(5, min(95, int(pct))))

        export_beat_lab_audio(
            input_path,
            output_path,
            output_fmt,
            params,
            start_time=start_time,
            end_time=end_time,
            progress_cb=_on_progress,
        )

        if not output_path.exists():
            raise RuntimeError(
                f"FFmpeg completed but output file was not created: {output_path.name}"
            )

        result_bytes = output_path.read_bytes()
        media_type   = _MIME.get(output_fmt.lower(), "application/octet-stream")
        job_store.set_done(job_id, result_bytes, output_filename, media_type)

    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        _log.exception("Beat Lab export job %s failed", job_id)
        job_store.set_error(job_id, f"Beat Lab export error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


@router.post(
    "/beat-lab/export",
    summary="Export full or IN-OUT trimmed audio through Beat Lab FFmpeg filter chain",
)
async def audio_beat_lab_export(
    file:            UploadFile      = File(...),
    target_format:   str             = Form("mp3"),
    params_json:     str             = Form("{}"),
    start_time:      float           = Form(0.0),
    end_time:        Optional[float] = Form(None),
    output_filename: Optional[str]   = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "audio.mp3"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else ""
    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    target_fmt = target_format.lower().lstrip(".")
    if target_fmt not in {"mp3", "wav", "flac", "opus"}:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported Beat Lab export format: '{target_fmt}'",
        )

    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = f"{stem or 'audio'}_beatlab"

    out_name = f"{out_stem}.{target_fmt}"
    job = job_store.create_job()
    _pool.submit(
        _run_beat_lab_export_job,
        job.id,
        raw,
        input_fmt,
        target_fmt,
        params,
        start_time,
        end_time,
        out_name,
    )

    return JSONResponse({"job_id": job.id}, status_code=202)


@router.post(
    "/compress",
    summary="Compress an audio file with a 30, 50, or 80 percent reduction preset",
)
async def audio_compress(
    file:              UploadFile       = File(...),
    compression_level: int              = Form(50),
    output_filename:   Optional[str]   = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "audio"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else ""

    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    if compression_level not in SUPPORTED_COMPRESSION_LEVELS:
        raise HTTPException(
            status_code=422,
            detail="Compression level must be 30, 50, or 80 percent.",
        )

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = f"{stem or 'audio'}_compressed"

    out_name = f"{out_stem}.{input_fmt}"
    job = job_store.create_job()
    _pool.submit(
        _run_compress_job,
        job.id,
        raw,
        input_fmt,
        compression_level,
        out_name,
    )

    return JSONResponse({"job_id": job.id}, status_code=202)


_BEAT_LAB_SESSIONS: dict[str, tuple[Path, Path]] = {}


def _cleanup_old_beat_lab_sessions(max_keep: int = 3) -> None:
    while len(_BEAT_LAB_SESSIONS) > max_keep:
        old_sid = next(iter(_BEAT_LAB_SESSIONS))
        old_dir, _ = _BEAT_LAB_SESSIONS.pop(old_sid)
        cleanup_temp_files(old_dir)


@router.delete(
    "/beat-lab/session/{session_id}",
    summary="Clean up a cached Beat Lab preview session",
)
async def audio_beat_lab_delete_session(session_id: str):
    entry = _BEAT_LAB_SESSIONS.pop(session_id, None)
    if entry:
        cleanup_temp_files(entry[0])
    return JSONResponse({"ok": True})


@router.post(
    "/beat-lab/preview",
    summary="Render a short Beat Lab processed preview clip (<= 10s) to WAV",
)
async def audio_beat_lab_preview(
    file:        Optional[UploadFile] = File(None),
    session_id:  Optional[str]        = Form(None),
    params_json: str                  = Form("{}"),
    start_time:  float                = Form(0.0),
    end_time:    Optional[float]      = Form(None),
):
    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    sid = (session_id or "").strip()
    if sid and sid in _BEAT_LAB_SESSIONS:
        _, input_path = _BEAT_LAB_SESSIONS[sid]
        if not input_path.exists():
            _BEAT_LAB_SESSIONS.pop(sid, None)
            sid = ""

    if not sid:
        if file is None:
            raise HTTPException(status_code=422, detail="Audio file or valid session_id is required.")
        raw = await file.read()
        original_name = file.filename or "audio.mp3"
        _, _, ext = original_name.rpartition(".")
        input_fmt = canonical_audio_format(ext) if ext else ""

        if input_fmt not in SUPPORTED_AUDIO_FORMATS:
            raise HTTPException(
                status_code=422,
                detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
            )

        runtime_root = get_audio_runtime_dir()
        tmp_dir = Path(tempfile.mkdtemp(prefix="beatlab_prev_", dir=runtime_root))
        input_path = tmp_dir / f"input.{input_fmt}"
        input_path.write_bytes(raw)
        sid = uuid.uuid4().hex
        _BEAT_LAB_SESSIONS[sid] = (tmp_dir, input_path)
        _cleanup_old_beat_lab_sessions(max_keep=3)

    try:
        preview_bytes = render_beat_lab_preview(
            input_path,
            params,
            start_time=start_time,
            end_time=end_time,
        )
        return Response(
            content=preview_bytes,
            media_type="audio/wav",
            headers={
                "Content-Disposition": 'inline; filename="beatlab_preview.wav"',
                "X-BeatLab-Session": sid,
            },
        )
    except Exception as exc:
        _log.exception("Beat Lab preview failed")
        raise HTTPException(status_code=500, detail=f"Beat Lab preview error: {exc}")


def _run_beat_lab_export_job(
    job_id: str,
    raw: bytes,
    input_suffix: str,
    output_fmt: str,
    params: dict,
    start_time: float,
    end_time: Optional[float],
    output_filename: str,
) -> None:
    runtime_root = get_audio_runtime_dir()
    tmp_dir      = Path(tempfile.mkdtemp(prefix="beatlab_", dir=runtime_root))
    input_path   = tmp_dir / f"input.{input_suffix}"
    output_path  = tmp_dir / output_filename

    try:
        input_path.write_bytes(raw)
        job_store.set_progress(job_id, 5)

        def _on_progress(pct: int) -> None:
            job_store.set_progress(job_id, max(5, min(95, int(pct))))

        export_beat_lab_audio(
            input_path,
            output_path,
            output_fmt,
            params,
            start_time=start_time,
            end_time=end_time,
            progress_cb=_on_progress,
        )

        if not output_path.exists():
            raise RuntimeError(
                f"FFmpeg completed but output file was not created: {output_path.name}"
            )

        result_bytes = output_path.read_bytes()
        media_type   = _MIME.get(output_fmt.lower(), "application/octet-stream")
        job_store.set_done(job_id, result_bytes, output_filename, media_type)

    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        _log.exception("Beat Lab export job %s failed", job_id)
        job_store.set_error(job_id, f"Beat Lab export error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


@router.post(
    "/beat-lab/export",
    summary="Export full or IN-OUT trimmed audio through Beat Lab FFmpeg filter chain",
)
async def audio_beat_lab_export(
    file:            UploadFile      = File(...),
    target_format:   str             = Form("mp3"),
    params_json:     str             = Form("{}"),
    start_time:      float           = Form(0.0),
    end_time:        Optional[float] = Form(None),
    output_filename: Optional[str]   = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "audio.mp3"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else ""
    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    target_fmt = target_format.lower().lstrip(".")
    if target_fmt not in {"mp3", "wav", "flac", "opus"}:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported Beat Lab export format: '{target_fmt}'",
        )

    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = f"{stem or 'audio'}_beatlab"

    out_name = f"{out_stem}.{target_fmt}"
    job = job_store.create_job()
    _pool.submit(
        _run_beat_lab_export_job,
        job.id,
        raw,
        input_fmt,
        target_fmt,
        params,
        start_time,
        end_time,
        out_name,
    )

    return JSONResponse({"job_id": job.id}, status_code=202)


def _run_trim_job(
    job_id: str,
    raw: bytes,
    input_suffix: str,
    start_time: float,
    end_time: float,
    output_filename: str,
) -> None:
    runtime_root = get_audio_runtime_dir()
    tmp_dir     = Path(tempfile.mkdtemp(prefix="trim_", dir=runtime_root))
    input_path  = tmp_dir / f"input.{input_suffix}"
    output_path = tmp_dir / output_filename

    try:
        input_path.write_bytes(raw)
        job_store.set_progress(job_id, 5)

        def _on_progress(pct: int) -> None:
            job_store.set_progress(job_id, max(5, min(95, int(pct))))

        trim_audio(
            input_path,
            output_path,
            start_time,
            end_time,
            input_suffix,
            progress_cb=_on_progress,
        )

        if not output_path.exists():
            raise RuntimeError(
                f"FFmpeg completed but output file was not created: {output_path.name}"
            )

        result_bytes = output_path.read_bytes()
        media_type   = _MIME.get(input_suffix.lower(), "application/octet-stream")
        job_store.set_done(job_id, result_bytes, output_filename, media_type)

    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        _log.exception("Audio trim job %s failed", job_id)
        job_store.set_error(job_id, f"Trim error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


@router.post(
    "/trim",
    summary="Trim an audio file between start_time and end_time using FFmpeg",
)
async def audio_trim(
    file:            UploadFile    = File(...),
    start_time:      float         = Form(...),
    end_time:        float         = Form(...),
    output_filename: Optional[str] = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "audio.mp3"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else ""

    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    if start_time < 0 or end_time <= start_time:
        raise HTTPException(
            status_code=422,
            detail="Invalid trim range: end_time must be greater than start_time.",
        )

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = f"{stem or 'audio'}_trimmed"

    out_name = f"{out_stem}.{input_fmt}"

    job = job_store.create_job()
    _pool.submit(
        _run_trim_job,
        job.id,
        raw,
        input_fmt,
        start_time,
        end_time,
        out_name,
    )

    return JSONResponse({"job_id": job.id}, status_code=202)


_BEAT_LAB_SESSIONS: dict[str, tuple[Path, Path]] = {}


def _cleanup_old_beat_lab_sessions(max_keep: int = 3) -> None:
    while len(_BEAT_LAB_SESSIONS) > max_keep:
        old_sid = next(iter(_BEAT_LAB_SESSIONS))
        old_dir, _ = _BEAT_LAB_SESSIONS.pop(old_sid)
        cleanup_temp_files(old_dir)


@router.delete(
    "/beat-lab/session/{session_id}",
    summary="Clean up a cached Beat Lab preview session",
)
async def audio_beat_lab_delete_session(session_id: str):
    entry = _BEAT_LAB_SESSIONS.pop(session_id, None)
    if entry:
        cleanup_temp_files(entry[0])
    return JSONResponse({"ok": True})


@router.post(
    "/beat-lab/preview",
    summary="Render a short Beat Lab processed preview clip (<= 10s) to WAV",
)
async def audio_beat_lab_preview(
    file:        Optional[UploadFile] = File(None),
    session_id:  Optional[str]        = Form(None),
    params_json: str                  = Form("{}"),
    start_time:  float                = Form(0.0),
    end_time:    Optional[float]      = Form(None),
):
    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    sid = (session_id or "").strip()
    if sid and sid in _BEAT_LAB_SESSIONS:
        _, input_path = _BEAT_LAB_SESSIONS[sid]
        if not input_path.exists():
            _BEAT_LAB_SESSIONS.pop(sid, None)
            sid = ""

    if not sid:
        if file is None:
            raise HTTPException(status_code=422, detail="Audio file or valid session_id is required.")
        raw = await file.read()
        original_name = file.filename or "audio.mp3"
        _, _, ext = original_name.rpartition(".")
        input_fmt = canonical_audio_format(ext) if ext else ""

        if input_fmt not in SUPPORTED_AUDIO_FORMATS:
            raise HTTPException(
                status_code=422,
                detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
            )

        runtime_root = get_audio_runtime_dir()
        tmp_dir = Path(tempfile.mkdtemp(prefix="beatlab_prev_", dir=runtime_root))
        input_path = tmp_dir / f"input.{input_fmt}"
        input_path.write_bytes(raw)
        sid = uuid.uuid4().hex
        _BEAT_LAB_SESSIONS[sid] = (tmp_dir, input_path)
        _cleanup_old_beat_lab_sessions(max_keep=3)

    try:
        preview_bytes = render_beat_lab_preview(
            input_path,
            params,
            start_time=start_time,
            end_time=end_time,
        )
        return Response(
            content=preview_bytes,
            media_type="audio/wav",
            headers={
                "Content-Disposition": 'inline; filename="beatlab_preview.wav"',
                "X-BeatLab-Session": sid,
            },
        )
    except Exception as exc:
        _log.exception("Beat Lab preview failed")
        raise HTTPException(status_code=500, detail=f"Beat Lab preview error: {exc}")


def _run_beat_lab_export_job(
    job_id: str,
    raw: bytes,
    input_suffix: str,
    output_fmt: str,
    params: dict,
    start_time: float,
    end_time: Optional[float],
    output_filename: str,
) -> None:
    runtime_root = get_audio_runtime_dir()
    tmp_dir      = Path(tempfile.mkdtemp(prefix="beatlab_", dir=runtime_root))
    input_path   = tmp_dir / f"input.{input_suffix}"
    output_path  = tmp_dir / output_filename

    try:
        input_path.write_bytes(raw)
        job_store.set_progress(job_id, 5)

        def _on_progress(pct: int) -> None:
            job_store.set_progress(job_id, max(5, min(95, int(pct))))

        export_beat_lab_audio(
            input_path,
            output_path,
            output_fmt,
            params,
            start_time=start_time,
            end_time=end_time,
            progress_cb=_on_progress,
        )

        if not output_path.exists():
            raise RuntimeError(
                f"FFmpeg completed but output file was not created: {output_path.name}"
            )

        result_bytes = output_path.read_bytes()
        media_type   = _MIME.get(output_fmt.lower(), "application/octet-stream")
        job_store.set_done(job_id, result_bytes, output_filename, media_type)

    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        _log.exception("Beat Lab export job %s failed", job_id)
        job_store.set_error(job_id, f"Beat Lab export error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


@router.post(
    "/beat-lab/export",
    summary="Export full or IN-OUT trimmed audio through Beat Lab FFmpeg filter chain",
)
async def audio_beat_lab_export(
    file:            UploadFile      = File(...),
    target_format:   str             = Form("mp3"),
    params_json:     str             = Form("{}"),
    start_time:      float           = Form(0.0),
    end_time:        Optional[float] = Form(None),
    output_filename: Optional[str]   = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "audio.mp3"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else ""
    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    target_fmt = target_format.lower().lstrip(".")
    if target_fmt not in {"mp3", "wav", "flac", "opus"}:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported Beat Lab export format: '{target_fmt}'",
        )

    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = f"{stem or 'audio'}_beatlab"

    out_name = f"{out_stem}.{target_fmt}"
    job = job_store.create_job()
    _pool.submit(
        _run_beat_lab_export_job,
        job.id,
        raw,
        input_fmt,
        target_fmt,
        params,
        start_time,
        end_time,
        out_name,
    )

    return JSONResponse({"job_id": job.id}, status_code=202)


@router.post(
    "/peaks",
    summary="Extract normalized waveform peaks and duration from an audio file",
)
async def audio_peaks(
    file:      UploadFile = File(...),
    num_peaks: int        = Form(360),
):
    raw = await file.read()
    original_name = file.filename or "audio.mp3"
    _, _, ext     = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else ""

    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    clamped_peaks = max(60, min(1000, int(num_peaks)))
    runtime_root  = get_audio_runtime_dir()
    tmp_dir       = Path(tempfile.mkdtemp(prefix="peaks_", dir=runtime_root))
    input_path    = tmp_dir / f"input.{input_fmt}"

    try:
        input_path.write_bytes(raw)
        duration, peaks = extract_audio_peaks(input_path, clamped_peaks)
        return JSONResponse({"duration": duration, "peaks": peaks})
    except Exception as exc:
        _log.exception("Audio peak extraction failed")
        raise HTTPException(status_code=500, detail=f"Peak extraction error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


@router.post(
    "/preview",
    summary="Decode an audio file into a browser-safe PCM WAV preview",
)
async def audio_preview(file: UploadFile = File(...)):
    """Provide a normalized preview for codecs/WAV variants Web Audio rejects."""
    raw = await file.read()
    original_name = file.filename or "audio.wav"
    _, _, ext = original_name.rpartition(".")
    input_fmt = canonical_audio_format(ext)

    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    runtime_root = get_audio_runtime_dir()
    tmp_dir = Path(tempfile.mkdtemp(prefix="preview_", dir=runtime_root))
    input_path = tmp_dir / f"input.{input_fmt}"
    try:
        input_path.write_bytes(raw)
        preview_bytes = normalize_audio_for_preview(input_path)
        return Response(
            content=preview_bytes,
            media_type="audio/wav",
            headers={"Content-Disposition": 'inline; filename="preview.wav"'},
        )
    except Exception as exc:
        _log.exception("Audio preview decode failed")
        raise HTTPException(status_code=500, detail=f"Preview decode error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


def _sanitize_part_name(name: str, fallback: str) -> str:
    cleaned = "".join(c if (c.isalnum() or c in "-_ ") else "_" for c in (name or "").strip())
    cleaned = cleaned.strip().replace(" ", "_")
    return cleaned or fallback


def _run_trim_parts_job(
    job_id: str,
    raw: bytes,
    input_suffix: str,
    parts: list[dict],
    output_zip_name: str,
) -> None:
    runtime_root = get_audio_runtime_dir()
    tmp_dir      = Path(tempfile.mkdtemp(prefix="trim_parts_", dir=runtime_root))
    input_path   = tmp_dir / f"input.{input_suffix}"
    zip_path     = tmp_dir / output_zip_name

    try:
        input_path.write_bytes(raw)
        job_store.set_progress(job_id, 5)

        total_parts = len(parts)
        part_files: list[tuple[Path, str]] = []
        used_names: set[str] = set()

        for idx, part in enumerate(parts):
            start_t = float(part["start"])
            end_t   = float(part["end"])
            base    = _sanitize_part_name(part.get("name", ""), f"part_{idx + 1}")
            arc_name = f"{base}.{input_suffix}"
            suffix_n = 2
            while arc_name.lower() in used_names:
                arc_name = f"{base}_{suffix_n}.{input_suffix}"
                suffix_n += 1
            used_names.add(arc_name.lower())

            out_part = tmp_dir / f"p{idx}_{arc_name}"
            base_pct = 5 + int((idx / total_parts) * 85)
            span_pct = max(1, int(85 / total_parts))

            def _on_part_progress(pct: int, _b: int = base_pct, _s: int = span_pct) -> None:
                scaled = _b + int((max(0, min(100, pct)) / 100.0) * _s)
                job_store.set_progress(job_id, max(5, min(90, scaled)))

            trim_audio(
                input_path,
                out_part,
                start_t,
                end_t,
                input_suffix,
                progress_cb=_on_part_progress,
            )
            if not out_part.exists():
                raise RuntimeError(f"FFmpeg failed to create part {idx + 1}: {arc_name}")
            part_files.append((out_part, arc_name))

        job_store.set_progress(job_id, 92)
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for p_path, arc_name in part_files:
                zf.write(p_path, arcname=arc_name)

        result_bytes = zip_path.read_bytes()
        job_store.set_done(job_id, result_bytes, output_zip_name, "application/zip")

    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        _log.exception("Audio trim-parts job %s failed", job_id)
        job_store.set_error(job_id, f"Parts trim error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


@router.post(
    "/trim-parts",
    summary="Trim multiple parts from an audio file and package them into a ZIP archive",
)
async def audio_trim_parts(
    file:            UploadFile    = File(...),
    parts_json:      str           = Form(...),
    output_filename: Optional[str] = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "audio.mp3"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else ""

    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    try:
        parsed = json.loads(parts_json)
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid parts_json payload.")

    if not isinstance(parsed, list) or len(parsed) == 0:
        raise HTTPException(status_code=422, detail="At least one part is required.")

    validated_parts: list[dict] = []
    for i, item in enumerate(parsed):
        if not isinstance(item, dict):
            raise HTTPException(status_code=422, detail=f"Part {i + 1} is invalid.")
        try:
            s = float(item["start"])
            e = float(item["end"])
        except (KeyError, TypeError, ValueError):
            raise HTTPException(status_code=422, detail=f"Part {i + 1} has invalid start/end times.")
        if s < 0 or e <= s:
            raise HTTPException(
                status_code=422,
                detail=f"Part {i + 1} has invalid range: end must be greater than start.",
            )
        validated_parts.append({"start": s, "end": e, "name": str(item.get("name") or f"part_{i + 1}")})

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = f"{stem or 'audio'}_parts"

    zip_name = f"{out_stem}.zip"
    job = job_store.create_job()
    _pool.submit(
        _run_trim_parts_job,
        job.id,
        raw,
        input_fmt,
        validated_parts,
        zip_name,
    )

    return JSONResponse({"job_id": job.id}, status_code=202)


_BEAT_LAB_SESSIONS: dict[str, tuple[Path, Path]] = {}


def _cleanup_old_beat_lab_sessions(max_keep: int = 3) -> None:
    while len(_BEAT_LAB_SESSIONS) > max_keep:
        old_sid = next(iter(_BEAT_LAB_SESSIONS))
        old_dir, _ = _BEAT_LAB_SESSIONS.pop(old_sid)
        cleanup_temp_files(old_dir)


@router.delete(
    "/beat-lab/session/{session_id}",
    summary="Clean up a cached Beat Lab preview session",
)
async def audio_beat_lab_delete_session(session_id: str):
    entry = _BEAT_LAB_SESSIONS.pop(session_id, None)
    if entry:
        cleanup_temp_files(entry[0])
    return JSONResponse({"ok": True})


@router.post(
    "/beat-lab/preview",
    summary="Render a short Beat Lab processed preview clip (<= 10s) to WAV",
)
async def audio_beat_lab_preview(
    file:        Optional[UploadFile] = File(None),
    session_id:  Optional[str]        = Form(None),
    params_json: str                  = Form("{}"),
    start_time:  float                = Form(0.0),
    end_time:    Optional[float]      = Form(None),
):
    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    sid = (session_id or "").strip()
    if sid and sid in _BEAT_LAB_SESSIONS:
        _, input_path = _BEAT_LAB_SESSIONS[sid]
        if not input_path.exists():
            _BEAT_LAB_SESSIONS.pop(sid, None)
            sid = ""

    if not sid:
        if file is None:
            raise HTTPException(status_code=422, detail="Audio file or valid session_id is required.")
        raw = await file.read()
        original_name = file.filename or "audio.mp3"
        _, _, ext = original_name.rpartition(".")
        input_fmt = canonical_audio_format(ext) if ext else ""

        if input_fmt not in SUPPORTED_AUDIO_FORMATS:
            raise HTTPException(
                status_code=422,
                detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
            )

        runtime_root = get_audio_runtime_dir()
        tmp_dir = Path(tempfile.mkdtemp(prefix="beatlab_prev_", dir=runtime_root))
        input_path = tmp_dir / f"input.{input_fmt}"
        input_path.write_bytes(raw)
        sid = uuid.uuid4().hex
        _BEAT_LAB_SESSIONS[sid] = (tmp_dir, input_path)
        _cleanup_old_beat_lab_sessions(max_keep=3)

    try:
        preview_bytes = render_beat_lab_preview(
            input_path,
            params,
            start_time=start_time,
            end_time=end_time,
        )
        return Response(
            content=preview_bytes,
            media_type="audio/wav",
            headers={
                "Content-Disposition": 'inline; filename="beatlab_preview.wav"',
                "X-BeatLab-Session": sid,
            },
        )
    except Exception as exc:
        _log.exception("Beat Lab preview failed")
        raise HTTPException(status_code=500, detail=f"Beat Lab preview error: {exc}")


def _run_beat_lab_export_job(
    job_id: str,
    raw: bytes,
    input_suffix: str,
    output_fmt: str,
    params: dict,
    start_time: float,
    end_time: Optional[float],
    output_filename: str,
) -> None:
    runtime_root = get_audio_runtime_dir()
    tmp_dir      = Path(tempfile.mkdtemp(prefix="beatlab_", dir=runtime_root))
    input_path   = tmp_dir / f"input.{input_suffix}"
    output_path  = tmp_dir / output_filename

    try:
        input_path.write_bytes(raw)
        job_store.set_progress(job_id, 5)

        def _on_progress(pct: int) -> None:
            job_store.set_progress(job_id, max(5, min(95, int(pct))))

        export_beat_lab_audio(
            input_path,
            output_path,
            output_fmt,
            params,
            start_time=start_time,
            end_time=end_time,
            progress_cb=_on_progress,
        )

        if not output_path.exists():
            raise RuntimeError(
                f"FFmpeg completed but output file was not created: {output_path.name}"
            )

        result_bytes = output_path.read_bytes()
        media_type   = _MIME.get(output_fmt.lower(), "application/octet-stream")
        job_store.set_done(job_id, result_bytes, output_filename, media_type)

    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        _log.exception("Beat Lab export job %s failed", job_id)
        job_store.set_error(job_id, f"Beat Lab export error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


@router.post(
    "/beat-lab/export",
    summary="Export full or IN-OUT trimmed audio through Beat Lab FFmpeg filter chain",
)
async def audio_beat_lab_export(
    file:            UploadFile      = File(...),
    target_format:   str             = Form("mp3"),
    params_json:     str             = Form("{}"),
    start_time:      float           = Form(0.0),
    end_time:        Optional[float] = Form(None),
    output_filename: Optional[str]   = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "audio.mp3"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else ""
    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    target_fmt = target_format.lower().lstrip(".")
    if target_fmt not in {"mp3", "wav", "flac", "opus"}:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported Beat Lab export format: '{target_fmt}'",
        )

    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = f"{stem or 'audio'}_beatlab"

    out_name = f"{out_stem}.{target_fmt}"
    job = job_store.create_job()
    _pool.submit(
        _run_beat_lab_export_job,
        job.id,
        raw,
        input_fmt,
        target_fmt,
        params,
        start_time,
        end_time,
        out_name,
    )

    return JSONResponse({"job_id": job.id}, status_code=202)


@router.post(
    "/save-recording",
    summary="Convert a browser-recorded audio stream (WebM/WAV) into the chosen output format",
)
async def audio_save_recording(
    file:            UploadFile    = File(...),
    target_format:   str           = Form("mp3"),
    output_filename: Optional[str] = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "recording.webm"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else "webm"
    if input_fmt not in (SUPPORTED_AUDIO_FORMATS | {"webm"}):
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported recording format: '{input_fmt}'",
        )

    target_fmt = target_format.lower().lstrip(".")
    if target_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported target audio format: '{target_fmt}'",
        )

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = stem or "recording"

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


_BEAT_LAB_SESSIONS: dict[str, tuple[Path, Path]] = {}


def _cleanup_old_beat_lab_sessions(max_keep: int = 3) -> None:
    while len(_BEAT_LAB_SESSIONS) > max_keep:
        old_sid = next(iter(_BEAT_LAB_SESSIONS))
        old_dir, _ = _BEAT_LAB_SESSIONS.pop(old_sid)
        cleanup_temp_files(old_dir)


@router.delete(
    "/beat-lab/session/{session_id}",
    summary="Clean up a cached Beat Lab preview session",
)
async def audio_beat_lab_delete_session(session_id: str):
    entry = _BEAT_LAB_SESSIONS.pop(session_id, None)
    if entry:
        cleanup_temp_files(entry[0])
    return JSONResponse({"ok": True})


@router.post(
    "/beat-lab/preview",
    summary="Render a short Beat Lab processed preview clip (<= 10s) to WAV",
)
async def audio_beat_lab_preview(
    file:        Optional[UploadFile] = File(None),
    session_id:  Optional[str]        = Form(None),
    params_json: str                  = Form("{}"),
    start_time:  float                = Form(0.0),
    end_time:    Optional[float]      = Form(None),
):
    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    sid = (session_id or "").strip()
    if sid and sid in _BEAT_LAB_SESSIONS:
        _, input_path = _BEAT_LAB_SESSIONS[sid]
        if not input_path.exists():
            _BEAT_LAB_SESSIONS.pop(sid, None)
            sid = ""

    if not sid:
        if file is None:
            raise HTTPException(status_code=422, detail="Audio file or valid session_id is required.")
        raw = await file.read()
        original_name = file.filename or "audio.mp3"
        _, _, ext = original_name.rpartition(".")
        input_fmt = canonical_audio_format(ext) if ext else ""

        if input_fmt not in SUPPORTED_AUDIO_FORMATS:
            raise HTTPException(
                status_code=422,
                detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
            )

        runtime_root = get_audio_runtime_dir()
        tmp_dir = Path(tempfile.mkdtemp(prefix="beatlab_prev_", dir=runtime_root))
        input_path = tmp_dir / f"input.{input_fmt}"
        input_path.write_bytes(raw)
        sid = uuid.uuid4().hex
        _BEAT_LAB_SESSIONS[sid] = (tmp_dir, input_path)
        _cleanup_old_beat_lab_sessions(max_keep=3)

    try:
        preview_bytes = render_beat_lab_preview(
            input_path,
            params,
            start_time=start_time,
            end_time=end_time,
        )
        return Response(
            content=preview_bytes,
            media_type="audio/wav",
            headers={
                "Content-Disposition": 'inline; filename="beatlab_preview.wav"',
                "X-BeatLab-Session": sid,
            },
        )
    except Exception as exc:
        _log.exception("Beat Lab preview failed")
        raise HTTPException(status_code=500, detail=f"Beat Lab preview error: {exc}")


def _run_beat_lab_export_job(
    job_id: str,
    raw: bytes,
    input_suffix: str,
    output_fmt: str,
    params: dict,
    start_time: float,
    end_time: Optional[float],
    output_filename: str,
) -> None:
    runtime_root = get_audio_runtime_dir()
    tmp_dir      = Path(tempfile.mkdtemp(prefix="beatlab_", dir=runtime_root))
    input_path   = tmp_dir / f"input.{input_suffix}"
    output_path  = tmp_dir / output_filename

    try:
        input_path.write_bytes(raw)
        job_store.set_progress(job_id, 5)

        def _on_progress(pct: int) -> None:
            job_store.set_progress(job_id, max(5, min(95, int(pct))))

        export_beat_lab_audio(
            input_path,
            output_path,
            output_fmt,
            params,
            start_time=start_time,
            end_time=end_time,
            progress_cb=_on_progress,
        )

        if not output_path.exists():
            raise RuntimeError(
                f"FFmpeg completed but output file was not created: {output_path.name}"
            )

        result_bytes = output_path.read_bytes()
        media_type   = _MIME.get(output_fmt.lower(), "application/octet-stream")
        job_store.set_done(job_id, result_bytes, output_filename, media_type)

    except ValueError as exc:
        job_store.set_error(job_id, str(exc))
    except Exception as exc:
        _log.exception("Beat Lab export job %s failed", job_id)
        job_store.set_error(job_id, f"Beat Lab export error: {exc}")
    finally:
        cleanup_temp_files(tmp_dir)


@router.post(
    "/beat-lab/export",
    summary="Export full or IN-OUT trimmed audio through Beat Lab FFmpeg filter chain",
)
async def audio_beat_lab_export(
    file:            UploadFile      = File(...),
    target_format:   str             = Form("mp3"),
    params_json:     str             = Form("{}"),
    start_time:      float           = Form(0.0),
    end_time:        Optional[float] = Form(None),
    output_filename: Optional[str]   = Form(None),
):
    raw = await file.read()

    original_name = file.filename or "audio.mp3"
    stem, _, ext  = original_name.rpartition(".")
    input_fmt     = canonical_audio_format(ext) if ext else ""
    if input_fmt not in SUPPORTED_AUDIO_FORMATS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported audio format: '{input_fmt or 'unknown'}'",
        )

    target_fmt = target_format.lower().lstrip(".")
    if target_fmt not in {"mp3", "wav", "flac", "opus"}:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported Beat Lab export format: '{target_fmt}'",
        )

    try:
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            params = {}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid params_json: {exc}")

    out_stem = (output_filename or "").strip()
    if out_stem:
        out_stem = out_stem.rpartition(".")[0] or out_stem
    else:
        out_stem = f"{stem or 'audio'}_beatlab"

    out_name = f"{out_stem}.{target_fmt}"
    job = job_store.create_job()
    _pool.submit(
        _run_beat_lab_export_job,
        job.id,
        raw,
        input_fmt,
        target_fmt,
        params,
        start_time,
        end_time,
        out_name,
    )

    return JSONResponse({"job_id": job.id}, status_code=202)
