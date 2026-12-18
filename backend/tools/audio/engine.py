"""
FFmpeg audio conversion engine — ToolCEO
=========================================
Shared subprocess wrapper for converting audio files across supported formats
(MP3, WAV, FLAC, AAC, OGG, M4A, OPUS, WMA) using the Media Module's FFmpeg binary.
"""

from __future__ import annotations

import array
import math
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Callable, Optional

from platform_tools import find_ffmpeg

SUPPORTED_AUDIO_FORMATS = {"mp3", "wav", "flac", "aac", "ogg", "m4a", "opus", "wma"}
SUPPORTED_COMPRESSION_LEVELS = {30, 50, 80}

# Some audio tools emit WAV data with a ``.vwav`` display extension. It is
# still a RIFF/WAV stream, so treat that extension as an input alias without
# exposing it as a separate conversion target.
AUDIO_FORMAT_ALIASES = {"vwav": "wav"}


def canonical_audio_format(fmt: str) -> str:
    """Return the supported format name for an extension or format label."""
    normalized = (fmt or "").lower().lstrip(".")
    return AUDIO_FORMAT_ALIASES.get(normalized, normalized)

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

# Compression presets intentionally keep the source extension.  The selected
# level controls bitrate/quality and, for lossless containers, sample rate and
# channel count as well.  Audio codecs do not provide a reliable byte-for-byte
# target, so these are quality profiles rather than fake size guarantees.
_COMPRESSION_CODEC_ARGS: dict[str, dict[int, list[str]]] = {
    "mp3": {
        30: ["-vn", "-c:a", "libmp3lame", "-b:a", "128k"],
        50: ["-vn", "-c:a", "libmp3lame", "-b:a", "96k"],
        80: ["-vn", "-c:a", "libmp3lame", "-b:a", "64k"],
    },
    "wav": {
        # Keep WAV as universally playable PCM.  ADPCM WAV can report a
        # shorter duration in some players because of block/header rounding;
        # resampling/channels reduces size without changing the timeline.
        30: ["-vn", "-c:a", "pcm_s16le", "-ar", "32000", "-ac", "2"],
        50: ["-vn", "-c:a", "pcm_s16le", "-ar", "22050", "-ac", "2"],
        80: ["-vn", "-c:a", "pcm_s16le", "-ar", "16000", "-ac", "1"],
    },
    "flac": {
        # FLAC is lossless; sample-rate/channel reduction is the only honest
        # way to offer meaningful stronger compression without changing the
        # output format or silently switching to a lossy codec.
        30: ["-vn", "-c:a", "flac", "-compression_level", "12"],
        50: ["-vn", "-c:a", "flac", "-compression_level", "12", "-ar", "32000"],
        80: ["-vn", "-c:a", "flac", "-compression_level", "12", "-ar", "22050", "-ac", "1"],
    },
    "aac": {
        30: ["-vn", "-c:a", "aac", "-b:a", "128k", "-f", "adts"],
        50: ["-vn", "-c:a", "aac", "-b:a", "96k", "-f", "adts"],
        80: ["-vn", "-c:a", "aac", "-b:a", "48k", "-f", "adts"],
    },
    "ogg": {
        30: ["-vn", "-c:a", "libvorbis", "-q:a", "4"],
        50: ["-vn", "-c:a", "libvorbis", "-q:a", "2"],
        80: ["-vn", "-c:a", "libvorbis", "-q:a", "0"],
    },
    "m4a": {
        30: ["-vn", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"],
        50: ["-vn", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart"],
        80: ["-vn", "-c:a", "aac", "-b:a", "48k", "-movflags", "+faststart"],
    },
    "opus": {
        30: ["-vn", "-c:a", "libopus", "-b:a", "96k"],
        50: ["-vn", "-c:a", "libopus", "-b:a", "64k"],
        80: ["-vn", "-c:a", "libopus", "-b:a", "32k"],
    },
    "wma": {
        30: ["-vn", "-c:a", "wmav2", "-b:a", "128k"],
        50: ["-vn", "-c:a", "wmav2", "-b:a", "96k"],
        80: ["-vn", "-c:a", "wmav2", "-b:a", "48k"],
    },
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
    src = canonical_audio_format(input_fmt)
    dst = canonical_audio_format(target_fmt)
    if src not in SUPPORTED_AUDIO_FORMATS:
        raise ValueError(f"Unsupported input audio format: '{src or 'unknown'}'")
    if dst not in SUPPORTED_AUDIO_FORMATS:
        raise ValueError(f"Unsupported target audio format: '{dst or 'unknown'}'")
    if src == dst:
        raise ValueError(f"Source and target format are both '{src.upper()}'")


def _run_ffmpeg_with_progress(
    cmd: list[str],
    total_secs_override: Optional[float] = None,
    progress_cb: Optional[Callable[[int], None]] = None,
    error_prefix: str = "FFmpeg failed",
) -> None:
    """Run an FFmpeg command and stream stderr Duration/time= for 5..95% progress."""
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

    total_secs: Optional[float] = total_secs_override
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
        raise RuntimeError(f"{error_prefix}: {detail}")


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
    _run_ffmpeg_with_progress(cmd, progress_cb=progress_cb, error_prefix="FFmpeg conversion failed")


def compression_codec_args(audio_fmt: str, reduction_pct: int) -> list[str]:
    """Return the FFmpeg arguments for one supported audio compression preset."""
    fmt = canonical_audio_format(audio_fmt)
    try:
        level = int(reduction_pct)
    except (TypeError, ValueError) as exc:
        raise ValueError("Compression level must be 30, 50, or 80 percent.") from exc
    if fmt not in SUPPORTED_AUDIO_FORMATS:
        raise ValueError(f"Unsupported input audio format: '{fmt or 'unknown'}'")
    if level not in SUPPORTED_COMPRESSION_LEVELS:
        raise ValueError("Compression level must be 30, 50, or 80 percent.")
    return list(_COMPRESSION_CODEC_ARGS[fmt][level])


def compress_audio(
    input_path: Path,
    output_path: Path,
    audio_fmt: str,
    reduction_pct: int,
    progress_cb: Optional[Callable[[int], None]] = None,
) -> None:
    """Compress audio into the same supported container using an FFmpeg preset."""
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError(
            "FFmpeg binary not found. Please install the Media Module from the Modules page."
        )

    codec_args = compression_codec_args(audio_fmt, reduction_pct)
    cmd = [
        ffmpeg_bin,
        "-y",
        "-hide_banner",
        "-loglevel", "info",
        "-i", str(input_path),
        "-map", "0:a:0",
        *codec_args,
        "-map_metadata", "0",
        str(output_path),
    ]
    _run_ffmpeg_with_progress(cmd, progress_cb=progress_cb, error_prefix="FFmpeg compression failed")


def trim_audio(
    input_path: Path,
    output_path: Path,
    start_time: float,
    end_time: float,
    output_fmt: str,
    progress_cb: Optional[Callable[[int], None]] = None,
) -> None:
    """
    Trim ``input_path`` between ``start_time`` and ``end_time`` (seconds) using FFmpeg.
    """
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError(
            "FFmpeg binary not found. Please install the Media Module from the Modules page."
        )

    if start_time < 0 or end_time <= start_time:
        raise ValueError("Invalid trim range: end_time must be greater than start_time.")

    fmt = output_fmt.lower().lstrip(".")
    codec_args = _TARGET_CODEC_ARGS.get(fmt)
    if not codec_args:
        raise ValueError(f"Unsupported audio format '{fmt}'")

    duration = end_time - start_time
    cmd = [
        ffmpeg_bin,
        "-y",
        "-hide_banner",
        "-loglevel", "info",
        "-ss", f"{start_time:.3f}",
        "-i", str(input_path),
        "-t", f"{duration:.3f}",
        *codec_args,
        str(output_path),
    ]
    _run_ffmpeg_with_progress(
        cmd,
        total_secs_override=duration,
        progress_cb=progress_cb,
        error_prefix="FFmpeg trim failed",
    )


def extract_audio_peaks(input_path: Path, num_peaks: int = 360) -> tuple[float, list[float]]:
    """
    Decode audio to 8 kHz mono f32le PCM via FFmpeg and compute normalized waveform peaks.
    Used as a fallback when the browser's Web Audio API cannot decode a format (e.g. WMA).
    """
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError(
            "FFmpeg binary not found. Please install the Media Module from the Modules page."
        )

    sample_rate = 8000
    cmd = [
        ffmpeg_bin,
        "-v", "error",
        "-i", str(input_path),
        "-ac", "1",
        "-ar", str(sample_rate),
        "-f", "f32le",
        "pipe:1",
    ]
    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    proc = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        creationflags=creationflags,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FFmpeg peak extraction failed: {err or proc.returncode}")

    samples = array.array("f")
    samples.frombytes(proc.stdout)
    total = len(samples)
    if total == 0:
        return 0.0, [0.05] * num_peaks

    duration = total / float(sample_rate)
    step = max(1, total // num_peaks)
    peaks: list[float] = []
    for i in range(num_peaks):
        start = i * step
        end = min(total, start + step)
        if start >= total:
            peaks.append(0.05)
            continue
        peak = max(abs(s) for s in samples[start:end])
        if math.isnan(peak) or math.isinf(peak):
            peak = 0.0
        peaks.append(peak)

    max_peak = max(peaks) if peaks else 1.0
    if max_peak > 0:
        peaks = [round(min(1.0, p / max_peak), 4) for p in peaks]
    return round(duration, 3), peaks


def normalize_audio_for_preview(input_path: Path) -> bytes:
    """Decode an audio file into a browser-safe PCM WAV preview.

    Chromium can reject otherwise valid WAV variants (for example, files using
    WAVE_FORMAT_EXTENSIBLE or unusual sample encodings). FFmpeg can decode
    those files reliably, and the resulting signed 16-bit PCM WAV is accepted
    by the Web Audio API in the desktop renderer.
    """
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError(
            "FFmpeg binary not found. Please install the Media Module from the Modules page."
        )

    cmd = [
        ffmpeg_bin,
        "-v", "error",
        "-i", str(input_path),
        "-vn",
        "-ac", "2",
        "-ar", "48000",
        "-c:a", "pcm_s16le",
        "-f", "wav",
        "pipe:1",
    ]
    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    proc = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        creationflags=creationflags,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FFmpeg preview decode failed: {err or proc.returncode}")
    if not proc.stdout:
        raise RuntimeError("FFmpeg preview decode returned no audio data")
    return proc.stdout


def cleanup_temp_files(tmp_dir: Path) -> None:
    """Best-effort cleanup of a job's temporary directory."""
    try:
        if tmp_dir.exists():
            shutil.rmtree(tmp_dir, ignore_errors=True)
    except Exception:
        pass
