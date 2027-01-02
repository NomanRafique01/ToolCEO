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


def _chain_atempo(factor: float) -> list[str]:
    """Chain FFmpeg atempo filters so any speed factor stays within [0.5, 2.0] per stage."""
    parts: list[str] = []
    f = max(0.125, min(8.0, float(factor)))
    while f > 2.0 + 1e-4:
        parts.append("atempo=2.0")
        f /= 2.0
    while f < 0.5 - 1e-4:
        parts.append("atempo=0.5")
        f /= 0.5
    if abs(f - 1.0) > 1e-3:
        parts.append(f"atempo={f:.4f}")
    return parts


def build_beat_lab_filter(
    params: dict,
    sample_rate: int = 44100,
    clip_duration: Optional[float] = None,
) -> str:
    """
    Build a deterministic FFmpeg -af filter chain string from Beat Lab state.
    Always appends alimiter when bass/sub-bass is boosted or limiter is enabled.
    """
    filters: list[str] = []
    bypass = params.get("bypass") or {}

    # 1. Time (Speed + Pitch)
    if not bypass.get("time"):
        speed = float(params.get("speed", 1.0))
        pitch = float(params.get("pitch", 0.0))
        speed = max(0.5, min(2.0, speed))
        pitch = max(-12.0, min(12.0, pitch))
        pitch_factor = 2.0 ** (pitch / 12.0)

        if abs(pitch) > 1e-2:
            filters.append(f"asetrate={int(sample_rate * pitch_factor)}")
            filters.append(f"aresample={sample_rate}")

        tempo_factor = speed / pitch_factor
        if abs(tempo_factor - 1.0) > 1e-3:
            filters.extend(_chain_atempo(tempo_factor))

    # 2. EQ
    bass_boosted = False
    if not bypass.get("eq"):
        sub_bass = float(params.get("subBass", 0.0))
        bass     = float(params.get("bass", 0.0))
        low_mid  = float(params.get("lowMid", 0.0))
        mid      = float(params.get("mid", 0.0))
        high_mid = float(params.get("highMid", 0.0))
        treble   = float(params.get("treble", 0.0))

        if sub_bass > 0.5 or bass > 0.5:
            bass_boosted = True
        if abs(sub_bass) > 0.05:
            filters.append(f"equalizer=f=45:t=q:w=1.0:g={sub_bass:.1f}")
        if abs(bass) > 0.05:
            filters.append(f"bass=g={bass:.1f}:f=100:w=0.6")
        if abs(low_mid) > 0.05:
            filters.append(f"equalizer=f=300:t=q:w=1.2:g={low_mid:.1f}")
        if abs(mid) > 0.05:
            filters.append(f"equalizer=f=1000:t=q:w=1.2:g={mid:.1f}")
        if abs(high_mid) > 0.05:
            filters.append(f"equalizer=f=3500:t=q:w=1.2:g={high_mid:.1f}")
        if abs(treble) > 0.05:
            filters.append(f"treble=g={treble:.1f}:f=9000:w=0.6")

    # 3. Reverb (aecho approximation)
    if not bypass.get("reverb"):
        wet     = max(0.0, min(100.0, float(params.get("reverbWet", 0.0))))
        size    = max(0.0, min(100.0, float(params.get("reverbSize", 45.0))))
        decay   = max(0.0, min(100.0, float(params.get("reverbDecay", 45.0))))
        damping = max(0.0, min(100.0, float(params.get("reverbDamping", 30.0))))
        if wet > 0.5:
            scale = 0.45 + (size / 100.0) * 1.35
            d1 = int(round(43 * scale))
            d2 = int(round(89 * scale))
            d3 = int(round(147 * scale))
            damp_factor = 1.0 - (damping / 100.0) * 0.35
            dec_base = (0.18 + (decay / 100.0) * 0.52) * damp_factor
            c1 = max(0.05, min(0.85, dec_base))
            c2 = max(0.04, min(0.80, dec_base * 0.78))
            c3 = max(0.03, min(0.75, dec_base * 0.56))
            in_g = max(0.45, 1.0 - (wet / 100.0) * 0.4)
            out_g = 0.65 + (wet / 100.0) * 0.30
            filters.append(
                f"aecho={in_g:.2f}:{out_g:.2f}:{d1}|{d2}|{d3}:{c1:.2f}|{c2:.2f}|{c3:.2f}"
            )

    # 4. Space (Stereo width, 8D pan, Chorus)
    if not bypass.get("space"):
        width  = max(0.0, min(100.0, float(params.get("stereoWidth", 0.0))))
        pan8d  = max(0.0, min(100.0, float(params.get("pan8d", 0.0))))
        chorus = max(0.0, min(100.0, float(params.get("chorusDepth", 0.0))))
        if width > 0.5:
            m_val = 1.0 + (width / 100.0) * 1.8
            filters.append(f"extrastereo=m={m_val:.2f}")
        if pan8d > 0.5:
            hz = 0.08 + (pan8d / 100.0) * 0.72
            filters.append(f"apulsator=hz={hz:.2f}:amount=0.85")
        if chorus > 0.5:
            depth = 0.2 + (chorus / 100.0) * 1.8
            filters.append(
                f"chorus=0.5:0.9:50|60|40:0.4|0.32|0.3:0.25|0.4|0.3:{depth:.2f}|{depth*1.15:.2f}|{depth*0.65:.2f}"
            )

    # 5. Vibe (Lo-fi, Tremolo, Phaser, Flanger)
    if not bypass.get("vibe"):
        lofi    = max(0.0, min(100.0, float(params.get("lofi", 0.0))))
        tremolo = max(0.0, min(100.0, float(params.get("tremolo", 0.0))))
        phaser  = max(0.0, min(100.0, float(params.get("phaser", 0.0))))
        flanger = max(0.0, min(100.0, float(params.get("flanger", 0.0))))
        if lofi > 0.5:
            hp = int(round(110 + lofi * 2.4))
            lp = int(round(14000 - lofi * 100))
            filters.append(f"highpass=f={hp}")
            filters.append(f"lowpass=f={lp}")
        if tremolo > 0.5:
            freq = 2.5 + (tremolo / 100.0) * 8.5
            dep  = 0.15 + (tremolo / 100.0) * 0.75
            filters.append(f"tremolo=f={freq:.2f}:d={dep:.2f}")
        if phaser > 0.5:
            spd = 0.3 + (phaser / 100.0) * 1.5
            filters.append(f"aphaser=in_gain=0.4:out_gain=0.74:delay=3.0:decay=0.4:speed={spd:.2f}:type=t")
        if flanger > 0.5:
            dep = 1.0 + (flanger / 100.0) * 8.0
            spd = 0.2 + (flanger / 100.0) * 1.6
            filters.append(f"flanger=delay=0:depth={dep:.2f}:regen=0:width=71:speed={spd:.2f}")

    # 6. Output (Volume, Fade in/out, Limiter)
    limiter_on = False
    if not bypass.get("output"):
        vol      = max(-18.0, min(12.0, float(params.get("volume", 0.0))))
        fade_in  = max(0.0, min(10.0, float(params.get("fadeIn", 0.0))))
        fade_out = max(0.0, min(10.0, float(params.get("fadeOut", 0.0))))
        limiter_on = bool(params.get("limiter", True))
        if abs(vol) > 0.05:
            filters.append(f"volume={vol:.1f}dB")
        if fade_in > 0.05:
            filters.append(f"afade=t=in:st=0:d={fade_in:.2f}")
        if fade_out > 0.05 and clip_duration and clip_duration > fade_out + 0.05:
            st_out = max(0.0, clip_duration - fade_out)
            filters.append(f"afade=t=out:st={st_out:.2f}:d={fade_out:.2f}")

    if limiter_on or bass_boosted:
        filters.append("alimiter=limit=0.95:attack=5:release=50")

    return ",".join(filters)


def _probe_audio_info(ffmpeg_bin: str, input_path: Path) -> tuple[int, float]:
    """Extract (sample_rate, duration_seconds) from FFmpeg stderr without extra binaries."""
    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    proc = subprocess.run(
        [ffmpeg_bin, "-hide_banner", "-i", str(input_path)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        creationflags=creationflags,
    )
    stderr = proc.stderr or ""
    sr = 44100
    sr_m = re.search(r"(\d{4,6})\s*Hz", stderr)
    if sr_m:
        sr = int(sr_m.group(1))
    dur = 0.0
    dur_m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", stderr)
    if dur_m:
        dur = _hms_to_seconds(dur_m.group(1), dur_m.group(2), dur_m.group(3))
    return sr, dur


def render_beat_lab_preview(
    input_path: Path,
    params: dict,
    start_time: float = 0.0,
    end_time: Optional[float] = None,
) -> bytes:
    """Render a short (<= 10s) Beat Lab preview clip to PCM WAV bytes."""
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError(
            "FFmpeg binary not found. Please install the Media Module from the Modules page."
        )

    sr, total_dur = _probe_audio_info(ffmpeg_bin, input_path)

    s = max(0.0, float(start_time))
    e = float(end_time) if end_time is not None and end_time > s else (total_dur or s + 10.0)
    clip_dur = min(10.0, max(0.2, e - s))

    af = build_beat_lab_filter(params, sample_rate=sr, clip_duration=clip_dur)
    cmd = [
        ffmpeg_bin,
        "-v", "error",
        "-ss", f"{s:.3f}",
        "-i", str(input_path),
        "-t", f"{clip_dur:.3f}",
        "-vn",
    ]
    if af:
        cmd.extend(["-af", af])
    cmd.extend([
        "-ac", "2",
        "-ar", str(sr),
        "-c:a", "pcm_s16le",
        "-f", "wav",
        "pipe:1",
    ])

    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    proc = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        creationflags=creationflags,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FFmpeg Beat Lab preview failed: {err or proc.returncode}")
    if not proc.stdout:
        raise RuntimeError("FFmpeg Beat Lab preview returned no audio data")
    return proc.stdout


def export_beat_lab_audio(
    input_path: Path,
    output_path: Path,
    output_fmt: str,
    params: dict,
    start_time: float = 0.0,
    end_time: Optional[float] = None,
    progress_cb: Optional[Callable[[int], None]] = None,
) -> None:
    """Export full or IN-OUT trimmed audio through Beat Lab's FFmpeg filter chain."""
    ffmpeg_bin = find_ffmpeg()
    if not ffmpeg_bin:
        raise RuntimeError(
            "FFmpeg binary not found. Please install the Media Module from the Modules page."
        )

    fmt = output_fmt.lower().lstrip(".")
    codec_args = _TARGET_CODEC_ARGS.get(fmt)
    if not codec_args:
        raise ValueError(f"Unsupported audio format '{fmt}'")

    sr, total_dur = _probe_audio_info(ffmpeg_bin, input_path)

    s = max(0.0, float(start_time))
    has_trim = end_time is not None and end_time > s and (total_dur <= 0 or (end_time - s) < total_dur - 0.05 or s > 0.05)
    clip_dur = (float(end_time) - s) if (end_time is not None and end_time > s) else (total_dur or None)

    speed = float(params.get("speed", 1.0)) if not (params.get("bypass") or {}).get("time") else 1.0
    expected_out_dur = (clip_dur / max(0.5, speed)) if clip_dur else None

    af = build_beat_lab_filter(params, sample_rate=sr, clip_duration=clip_dur)

    cmd = [ffmpeg_bin, "-y", "-hide_banner", "-loglevel", "info"]
    if has_trim and end_time is not None:
        cmd.extend(["-ss", f"{s:.3f}", "-i", str(input_path), "-t", f"{(float(end_time) - s):.3f}"])
    else:
        cmd.extend(["-i", str(input_path)])

    cmd.extend(["-vn"])
    if af:
        cmd.extend(["-af", af])
    cmd.extend([*codec_args, str(output_path)])

    _run_ffmpeg_with_progress(
        cmd,
        total_secs_override=expected_out_dur,
        progress_cb=progress_cb,
        error_prefix="FFmpeg Beat Lab export failed",
    )
