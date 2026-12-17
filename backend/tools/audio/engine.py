"""
FFmpeg audio conversion engine — ToolCEO
=========================================
Shared subprocess wrapper for converting audio files across supported formats
(MP3, WAV, FLAC, AAC, OGG, M4A, OPUS, WMA) using the Media Module's FFmpeg binary.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Callable, Optional

from platform_tools import find_ffmpeg

SUPPORTED_AUDIO_FORMATS = {"mp3", "wav", "flac", "aac", "ogg", "m4a", "opus", "wma"}

# FFmpeg codec & muxer flags per target format
_TARGET_CODEC_ARGS: dict[str, list[str]] = {
    "mp3":  ["-vn", "-c:a", "libmp3lame", "-b:a", "192k"],
    "wav":  ["-vn", "-c:a", "pcm_s16le"],
    "flac": ["-vn", "-c:a", "flac"],
    "aac":  ["-vn", "-c:a", "aac", "-b:a", "192k", "-f", "adts"],
    "ogg":  ["-vn", "-c:a", "libvorbis", "-q:a", "5"],
    "m4a":  ["-vn", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"],
    "opus": ["-vn", "-c:a", "libopus", "-b:a", "128k"],
    "wma":  ["-vn", "-c:a", "wmav2", "-b:a", "192k"],
}

_DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)")
_TIME_RE     = re.compile(r"time=(\d+):(\d+):(\d+(?:\.\d+)?)")


def _hms_to_seconds(h: str, m: str, s: str) -> float:
    return int(h) * 3600.0 + int(m) * 60.0 + float(s)


def get_audio_runtime_dir() -> Path:
    """Return a writable temporary workspace directory for audio jobs."""
    root = Path(tempfile.gettempdir()) / "toolceo_audio"
    root.mkdir(parents=True, exist_ok=True)
    return root


def validate_formats(input_fmt: str, target_fmt: str) -> None:
    """Validate that input and target audio formats are supported and distinct."""
    src = input_fmt.lower().lstrip(".")
    dst = target_fmt.lower().lstrip(".")
    if src not in SUPPORTED_AUDIO_FORMATS:
        raise ValueError(f"Unsupported input audio format: '{src or 'unknown'}'")
    if dst not in SUPPORTED_AUDIO_FORMATS:
        raise ValueError(f"Unsupported target audio format: '{dst or 'unknown'}'")
    if src == dst:
        raise ValueError(f"Source and target format are both '{src.upper()}'")


def convert_audio(
    input_path: Path,
    output_path: Path,
    target_fmt: str,
    progress_cb: Optional[Callable[[int], None]] = None,
) -> None:
    """
    Convert ``input_path`` to ``output_path`` using FFmpeg.

    Streams stderr lines to compute 5..95% progress from Duration and time=.
    """
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError(
            "FFmpeg binary not found. Please install the Media Module from the Modules page."
        )

    dst = target_fmt.lower().lstrip(".")
    codec_args = _TARGET_CODEC_ARGS.get(dst)
    if not codec_args:
        raise ValueError(f"No codec configuration for target format '{dst}'")

    cmd = [
        ffmpeg_bin,
        "-y",
        "-hide_banner",
        "-loglevel", "info",
        "-i", str(input_path),
        *codec_args,
        str(output_path),
    ]

    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        creationflags=creationflags,
    )

    total_secs: Optional[float] = None
    last_pct = 5
    tail_lines: list[str] = []

    assert proc.stderr is not None
    for raw_line in proc.stderr:
        line = raw_line.strip()
        if line:
            tail_lines.append(line)
            if len(tail_lines) > 12:
                tail_lines.pop(0)

        if total_secs is None:
            m_dur = _DURATION_RE.search(line)
            if m_dur:
                dur = _hms_to_seconds(*m_dur.groups())
                if dur > 0:
                    total_secs = dur

        if total_secs and progress_cb is not None:
            m_t = _TIME_RE.search(line)
            if m_t:
                cur = _hms_to_seconds(*m_t.groups())
                pct = 5 + int(min(1.0, max(0.0, cur / total_secs)) * 90)
                if pct > last_pct:
                    last_pct = pct
                    progress_cb(pct)

    ret = proc.wait()
    if ret != 0:
        detail = " | ".join(tail_lines[-3:]) if tail_lines else f"exit code {ret}"
        raise RuntimeError(f"FFmpeg conversion failed: {detail}")


def cleanup_temp_files(tmp_dir: Path) -> None:
    """Best-effort cleanup of a job's temporary directory."""
    try:
        if tmp_dir.exists():
            shutil.rmtree(tmp_dir, ignore_errors=True)
    except Exception:
        pass
