"""
tools/custom_tools/downloader.py

High-speed media downloader router for ToolCEO Custom Tools.
Uses yt-dlp + aria2c (when installed) + FFmpeg (when installed).

Endpoints:
  GET  /api/custom/downloader/default-dir
  POST /api/custom/downloader/info
  POST /api/custom/downloader/start
"""

from __future__ import annotations

import asyncio
import importlib.util
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import jobs as job_store
from job_executor import job_executor
from platform_tools import find_aria2, find_ffmpeg, find_ytdlp, get_subprocess_kwargs

router = APIRouter(prefix="/custom/downloader", tags=["Custom Tools"])

_VIDEO_CONTAINERS = {"mp4", "mkv", "webm"}
_AUDIO_FORMATS = {"mp3", "m4a", "flac", "wav", "opus", "aac", "ogg"}
_AUDIO_BITRATES = {"320", "256", "192", "128"}
_COOKIE_BROWSERS = {"chrome", "edge", "firefox", "brave", "opera", "vivaldi", "chromium"}
_AUTO_COOKIE_BROWSERS = ("firefox", "edge", "chrome", "brave", "opera")
_last_working_browser: Optional[str] = None
_PROG_RE = re.compile(r"TOOLCEO_PROG:\s*([^\r\n]+)")
_STD_PROG_RE = re.compile(r"\[download\]\s+([0-9]+(?:\.[0-9]+)?)%")
_ARIA2_PROG_RE = re.compile(
    r"\[#\w+\s+([0-9.]+)([KMGT]?i?B)/([0-9.]+)([KMGT]?i?B)\(([0-9]+)%\).*?DL:([0-9.]+)([KMGT]?i?B)",
    re.IGNORECASE,
)


def _unit_to_bytes(num_str: str, unit: str) -> int:
    try:
        val = float(num_str)
    except (TypeError, ValueError):
        return 0
    u = (unit or "").upper()
    mult = 1
    if u.startswith("K"):
        mult = 1024
    elif u.startswith("M"):
        mult = 1024 ** 2
    elif u.startswith("G"):
        mult = 1024 ** 3
    elif u.startswith("T"):
        mult = 1024 ** 4
    return int(val * mult)


class ProbeRequest(BaseModel):
    url: str
    cookies_browser: Optional[str] = None
    cookies_file: Optional[str] = None
    po_token: Optional[str] = None
    visitor_data: Optional[str] = None


class StartDownloadRequest(BaseModel):
    url: str
    mode: str = "video"          # "video" | "audio"
    quality: str = "best"        # "best" or a numeric source height such as "4320"
    format: str = "mp4"          # video container or audio format
    bitrate: str = "320"         # audio bitrate kbps
    output_dir: Optional[str] = None
    filename: Optional[str] = None
    cookies_browser: Optional[str] = None
    cookies_file: Optional[str] = None
    po_token: Optional[str] = None
    visitor_data: Optional[str] = None
    direct_streams: Optional[dict] = None
    sabr_bridge_url: Optional[str] = None


def _default_downloads_dir() -> Path:
    downloads = Path.home() / "Downloads"
    if downloads.exists():
        return downloads
    return Path.home()


def _sanitize_filename(name: str, fallback: str = "download") -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", (name or "").strip())
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    return (cleaned[:120] or fallback)


def _format_duration(seconds: float | int | None) -> str:
    if not seconds or seconds <= 0:
        return ""
    total = int(seconds)
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    if h > 0:
        return f"{h}:{m:02d}:{s:02d}"
    return f"{m}:{s:02d}"


def _available_video_heights(formats: list[dict]) -> list[str]:
    """Return every distinct playable video height reported by yt-dlp.

    YouTube does not have a finite quality ladder. New codecs and devices can
    expose heights such as 240p, 4320p, or other source-specific values, so the
    UI must be driven by the formats returned for this video rather than a
    hard-coded list of tiers.
    """
    heights: set[int] = set()
    for fmt in formats or []:
        if not isinstance(fmt, dict):
            continue
        try:
            height = int(float(fmt.get("height") or 0))
        except (TypeError, ValueError):
            continue
        vcodec = str(fmt.get("vcodec") or "").strip().lower()
        if height > 0 and vcodec != "none":
            heights.add(height)
    return [str(height) for height in sorted(heights, reverse=True)]


def _normalize_browser(browser: Optional[str]) -> Optional[str]:
    b = (browser or "").strip().lower()
    return b if b in _COOKIE_BROWSERS else None


def _needs_auth_fallback(raw: str) -> bool:
    lower = (raw or "").lower()
    return any(
        tok in lower
        for tok in (
            "sign in to confirm",
            "confirm you",
            "not a bot",
            "login required",
            "cookie",
            "dpapi",
            "database",
            "private",
            "403",
            "429",
        )
    )


def _friendly_ytdlp_error(raw: str, has_cookies: bool) -> str:
    msg = re.sub(r"^ERROR:\s*", "", (raw or "").strip())
    msg = msg.replace("\ufffd", "'")
    lower = msg.lower()
    if "could not copy" in lower and "cookie database" in lower:
        return "This site requires browser sign-in, and your browser's cookie database is currently locked. Close your browser (or sign in using Firefox) and try again."
    if "sign in to confirm" in lower or "login required" in lower or "cookies" in lower:
        return "YouTube rejected this anonymous request. Sign in to YouTube in Firefox, Chrome, or Edge and retry; ToolCEO will use that signed-in browser session automatically."
    return msg or "Could not detect media from this link."


def _valid_cookies_file(cookies_file: Optional[str]) -> Optional[str]:
    if not cookies_file:
        return None
    p = Path(cookies_file)
    if p.is_file() and p.stat().st_size > 0:
        return str(p)
    return None


def _ytdlp_base_cmd(ytdlp: str) -> list[str]:
    """Use the venv yt_dlp module when available so plugins like bgutil-pot load."""
    if importlib.util.find_spec("yt_dlp") is not None:
        return [sys.executable, "-m", "yt_dlp"]
    return [ytdlp]


def _run_probe_cmd(
    ytdlp: str,
    url: str,
    browser: Optional[str] = None,
    cookies_file: Optional[str] = None,
    po_token: Optional[str] = None,
    visitor_data: Optional[str] = None,
) -> subprocess.CompletedProcess:
    cmd = [
        *_ytdlp_base_cmd(ytdlp),
        "--dump-single-json",
        "--no-playlist",
        "--no-warnings",
        "--skip-download",
        "--socket-timeout", "12",
    ]
    if browser:
        cmd.extend(["--cookies-from-browser", browser])
    elif cookies_file:
        cmd.extend(["--cookies", cookies_file])
    if po_token:
        yt_args = [f"po_token=web.gvs+{po_token}"]
        if visitor_data:
            yt_args.append(f"visitor_data={visitor_data}")
        cmd.extend(["--extractor-args", "youtube:" + ";".join(yt_args)])
    cmd.append(url)
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=25,
        **get_subprocess_kwargs(),
    )


def _validate_url(url: str) -> str:
    u = (url or "").strip()
    if not u:
        raise HTTPException(status_code=422, detail="Please paste a valid media link.")
    if not re.match(r"^https?://", u, re.IGNORECASE):
        u = "https://" + u
    return u


def _unique_dest_path(directory: Path, stem: str, ext: str) -> Path:
    ext_clean = ext.lstrip(".") or "mp4"
    candidate = directory / f"{stem}.{ext_clean}"
    if not candidate.exists():
        return candidate
    idx = 1
    while True:
        candidate = directory / f"{stem} ({idx}).{ext_clean}"
        if not candidate.exists():
            return candidate
        idx += 1


def _kill_process_tree(proc: subprocess.Popen) -> None:
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                **get_subprocess_kwargs(),
            )
        else:
            proc.terminate()
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


@router.get("/default-dir", summary="Return default download directory")
async def get_default_dir():
    return JSONResponse({"ok": True, "path": str(_default_downloads_dir())})


@router.post("/info", summary="Probe video/audio metadata and available qualities")
async def probe_media_info(req: ProbeRequest):
    global _last_working_browser

    ytdlp = find_ytdlp()
    if not ytdlp:
        raise HTTPException(
            status_code=503,
            detail="Downloader Module is not installed. Please install it from Modules.",
        )

    url = _validate_url(req.url)
    browser = _normalize_browser(req.cookies_browser)
    cookies_file = _valid_cookies_file(req.cookies_file)

    # Try the caller-provided cookies first. If YouTube rejects the anonymous
    # or guest-cookie request, try installed browser sessions in sequence. The
    # browser fallback is only reached after an auth/bot response, so ordinary
    # public links keep the fast path and do not touch browser cookies.
    probe_strategies: list[tuple[Optional[str], Optional[str]]] = [(browser, cookies_file)]
    if not browser:
        seen: set[str] = set()
        for candidate in (_last_working_browser, *_AUTO_COOKIE_BROWSERS):
            normalized = _normalize_browser(candidate)
            if normalized and normalized not in seen:
                seen.add(normalized)
                probe_strategies.append((normalized, None))

    proc = None
    raw_err = ""
    for strategy_idx, (strategy_browser, strategy_file) in enumerate(probe_strategies):
        try:
            proc = await asyncio.to_thread(
                _run_probe_cmd,
                ytdlp,
                url,
                strategy_browser,
                strategy_file,
                req.po_token if not strategy_browser else None,
                req.visitor_data if not strategy_browser else None,
            )
        except subprocess.TimeoutExpired:
            if strategy_idx == 0:
                raise HTTPException(status_code=504, detail="Link detection timed out. Please try again.")
            continue
        except Exception as exc:
            if strategy_idx == 0:
                raise HTTPException(status_code=500, detail=f"Could not launch yt-dlp: {exc}")
            continue

        if proc.returncode == 0:
            browser = strategy_browser
            cookies_file = strategy_file
            if browser:
                _last_working_browser = browser
            break

        err_lines = [ln.strip() for ln in (proc.stderr or "").splitlines() if ln.strip()]
        raw_err = err_lines[-1] if err_lines else ""
        if not _needs_auth_fallback(raw_err):
            break
    else:
        proc = None

    if proc is None or proc.returncode != 0:
        if _needs_auth_fallback(raw_err):
            return JSONResponse(
                status_code=401,
                content={
                    "detail": _friendly_ytdlp_error(raw_err, bool(browser or cookies_file)),
                    "auth_required": True,
                },
            )
        raise HTTPException(status_code=422, detail=_friendly_ytdlp_error(raw_err, bool(browser or cookies_file)))

    try:
        info = json.loads(proc.stdout)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Invalid metadata response: {exc}")

    formats = info.get("formats") or []
    available_qualities = _available_video_heights(formats)
    title = info.get("title") or "Downloaded Media"
    duration = info.get("duration") or 0

    return JSONResponse({
        "ok": True,
        "url": url,
        "title": title,
        "default_filename": _sanitize_filename(title, "video"),
        "thumbnail": info.get("thumbnail") or "",
        "duration": duration,
        "duration_str": _format_duration(duration),
        "extractor": info.get("extractor_key") or info.get("extractor") or "Web",
        "uploader": info.get("uploader") or info.get("channel") or "",
        "video_qualities": available_qualities,
        "audio_formats": ["mp3", "m4a", "flac", "wav", "opus", "aac", "ogg"],
        "cookies_browser": browser or None,
    })


def _parse_int(val: str) -> int:
    try:
        v = val.strip()
        if not v or v.upper() in ("NA", "NONE"):
            return 0
        return max(0, int(float(v)))
    except (TypeError, ValueError):
        return 0


def _parse_float(val: str) -> float:
    try:
        v = val.strip()
        if not v or v.upper() in ("NA", "NONE"):
            return 0.0
        return max(0.0, float(v))
    except (TypeError, ValueError):
        return 0.0


def _build_ytdlp_cmd(
    ytdlp: str,
    url: str,
    mode: str,
    quality: str,
    out_format: str,
    bitrate: str,
    out_tmpl: str,
    ffmpeg: Optional[str],
    aria2: Optional[str],
    cookies_file: Optional[str],
    cookies_browser: Optional[str],
    po_token: Optional[str],
    visitor_data: Optional[str],
    player_client: Optional[str] = None,
) -> list[str]:
    cmd = [
        *_ytdlp_base_cmd(ytdlp),
        "--no-playlist",
        "--no-warnings",
        "--newline",
        "--continue",
        "--progress",
        "--progress-template",
        "download:TOOLCEO_PROG:%(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s",
        "--concurrent-fragments", "16",
        "--retries", "15",
        "--fragment-retries", "15",
        "--socket-timeout", "30",
        "-o", out_tmpl,
    ]

    if ffmpeg:
        cmd.extend(["--ffmpeg-location", str(Path(ffmpeg).parent)])

    if shutil.which("node"):
        cmd.extend(["--js-runtimes", "node"])

    if aria2:
        cmd.extend([
            "--downloader", aria2,
            "--downloader-args", "aria2c:-x 16 -s 16 -k 1M --summary-interval=1 --console-log-level=notice",
        ])

    if cookies_browser:
        cmd.extend(["--cookies-from-browser", cookies_browser])
    elif cookies_file:
        cmd.extend(["--cookies", cookies_file])

    yt_args: list[str] = []
    if player_client:
        yt_args.append(f"player_client={player_client}")
    elif po_token:
        yt_args.append("player_client=web")
    if po_token:
        yt_args.append(f"po_token=web.gvs+{po_token}")
        if visitor_data:
            yt_args.append(f"visitor_data={visitor_data}")
    if yt_args:
        cmd.extend(["--extractor-args", "youtube:" + ";".join(yt_args)])

    if mode == "audio":
        audio_fmt = out_format if out_format in _AUDIO_FORMATS else "mp3"
        q_kbps = bitrate if bitrate in _AUDIO_BITRATES else "320"
        cmd.extend([
            "-f", "bestaudio/best",
            "-x",
            "--audio-format", audio_fmt,
            "--audio-quality", f"{q_kbps}K",
        ])
    else:
        container = out_format if out_format in _VIDEO_CONTAINERS else "mp4"
        if quality != "best" and quality.isdigit():
            h = int(quality)
            if container == "mp4":
                fmt_expr = (
                    f"bestvideo[height<={h}][vcodec^=avc1]+bestaudio[acodec^=mp4a]/"
                    f"bestvideo[height<={h}][ext=mp4]+bestaudio[ext=m4a]/"
                    f"bestvideo[height<={h}]+bestaudio/best[height<={h}]/best"
                )
            else:
                fmt_expr = f"bestvideo[height<={h}]+bestaudio/best[height<={h}]/best"
        else:
            if container == "mp4":
                fmt_expr = (
                    "bestvideo[vcodec^=avc1]+bestaudio[acodec^=mp4a]/"
                    "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best"
                )
            else:
                fmt_expr = "bestvideo+bestaudio/best"
        cmd.extend([
            "-f", fmt_expr,
            "--merge-output-format", container,
        ])

    cmd.append(url)
    return cmd


def _run_download_job(
    job_id: str,
    url: str,
    mode: str,
    quality: str,
    out_format: str,
    bitrate: str,
    output_dir: Path,
    stem: str,
    cookies_browser: Optional[str] = None,
    cookies_file: Optional[str] = None,
    po_token: Optional[str] = None,
    visitor_data: Optional[str] = None,
    direct_streams: Optional[dict] = None,
) -> None:
    global _last_working_browser
    ytdlp = find_ytdlp()
    if not ytdlp:
        job_store.set_error(job_id, "Downloader Module is not installed.")
        return

    aria2 = find_aria2()
    ffmpeg = find_ffmpeg()
    tmp_dir = Path(tempfile.mkdtemp(prefix="toolceo_dl_"))

    try:
        job_store.set_job_metadata(job_id, phase="starting", speed_bps=0.0)
        job_store.set_progress(job_id, 0)
        output_dir.mkdir(parents=True, exist_ok=True)
        out_tmpl = str(tmp_dir / "media.%(ext)s")

        is_youtube = bool(re.search(r"(?:youtube\.com|youtu\.be)/", url, re.IGNORECASE))
        effective_aria2 = None if is_youtube else aria2

        # Build ordered auth & downloader strategies:
        # For YouTube, native yt-dlp (--concurrent-fragments 16) avoids aria2c 403s
        # and streams exact TOOLCEO_PROG byte/speed metrics.
        strategies: list[tuple[Optional[str], Optional[str], Optional[str], Optional[str]]] = []
        if cookies_file or cookies_browser:
            strategies.append((cookies_file, cookies_browser, effective_aria2, None))
            if effective_aria2:
                strategies.append((cookies_file, cookies_browser, None, None))
        strategies.append((None, None, effective_aria2, None))
        if is_youtube:
            strategies.append((None, None, None, "tv,web_safari"))
        if effective_aria2:
            strategies.append((None, None, None, None))
        if not cookies_browser:
            seen_browsers: set[str] = set()
            for candidate in (_last_working_browser, *_AUTO_COOKIE_BROWSERS):
                normalized = _normalize_browser(candidate)
                if normalized and normalized not in seen_browsers:
                    seen_browsers.add(normalized)
                    strategies.append((None, normalized, None, None))
        elif _last_working_browser and _last_working_browser != cookies_browser:
            strategies.append((None, _last_working_browser, None, None))

        strat_idx = 0
        last_err_line = ""
        last_pct = 0
        succeeded = False

        while strat_idx < len(strategies):
            job = job_store.get_job(job_id)
            if not job or job_store.is_cancelled(job_id):
                job_store.set_cancelled(job_id)
                return

            if job_store.is_paused(job_id):
                job.resume_event.wait()
                if job_store.is_cancelled(job_id):
                    job_store.set_cancelled(job_id)
                    return
                continue

            c_file, c_browser, use_aria2, p_client = strategies[strat_idx]
            cmd = _build_ytdlp_cmd(
                ytdlp, url, mode, quality, out_format, bitrate, out_tmpl,
                ffmpeg, use_aria2, c_file, c_browser,
                po_token if not c_browser else None,
                visitor_data if not c_browser else None,
                player_client=p_client,
            )

            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                **get_subprocess_kwargs(),
            )

            stop_watch = threading.Event()
            paused_this_run = False

            def _watch_state() -> None:
                nonlocal paused_this_run
                while not stop_watch.is_set():
                    if job_store.is_cancelled(job_id):
                        _kill_process_tree(proc)
                        return
                    if job_store.is_paused(job_id):
                        paused_this_run = True
                        _kill_process_tree(proc)
                        return
                    stop_watch.wait(0.2)

            watcher = threading.Thread(target=_watch_state, daemon=True)
            watcher.start()

            run_err_line = ""
            if proc.stdout is not None:
                for raw_line in proc.stdout:
                    if job_store.is_cancelled(job_id) or job_store.is_paused(job_id):
                        break
                    line = raw_line.strip()
                    if not line:
                        continue
                    m = _PROG_RE.search(line)
                    if m:
                        parts = m.group(1).split("|")
                        pct_str = parts[0].replace("%", "").strip()
                        dl_bytes = _parse_int(parts[1]) if len(parts) > 1 else 0
                        tot_bytes = _parse_int(parts[2]) if len(parts) > 2 else 0
                        if tot_bytes <= 0 and len(parts) > 3:
                            tot_bytes = _parse_int(parts[3])
                        speed_bps = _parse_float(parts[4]) if len(parts) > 4 else 0.0
                        job_store.set_job_metadata(
                            job_id,
                            downloaded_bytes=dl_bytes,
                            total_bytes=tot_bytes,
                            speed_bps=speed_bps,
                            phase="downloading",
                        )
                        try:
                            pct = int(float(pct_str))
                            mapped = max(last_pct, min(92, int(pct * 0.92)))
                            if mapped > last_pct:
                                last_pct = mapped
                                job_store.set_progress(job_id, mapped)
                        except ValueError:
                            pass
                    else:
                        am = _ARIA2_PROG_RE.search(line)
                        if am:
                            dl_b = _unit_to_bytes(am.group(1), am.group(2))
                            tot_b = _unit_to_bytes(am.group(3), am.group(4))
                            pct_val = int(am.group(5))
                            spd_b = float(_unit_to_bytes(am.group(6), am.group(7)))
                            job_store.set_job_metadata(
                                job_id,
                                downloaded_bytes=dl_b,
                                total_bytes=tot_b,
                                speed_bps=spd_b,
                                phase="downloading",
                            )
                            mapped = max(last_pct, min(92, int(pct_val * 0.92)))
                            if mapped > last_pct:
                                last_pct = mapped
                                job_store.set_progress(job_id, mapped)
                        else:
                            sm = _STD_PROG_RE.search(line)
                            if sm:
                                try:
                                    pct = int(float(sm.group(1)))
                                    mapped = max(last_pct, min(92, int(pct * 0.92)))
                                    if mapped > last_pct:
                                        last_pct = mapped
                                        job_store.set_progress(job_id, mapped)
                                except ValueError:
                                    pass
                            elif line.startswith("[download] Destination:"):
                                job_store.set_job_metadata(job_id, phase="downloading")
                            elif "[Merger]" in line or "[ExtractAudio]" in line or "[Fixup" in line:
                                job_store.set_job_metadata(job_id, phase="processing", speed_bps=0.0)
                                job_store.set_progress(job_id, 94)
                            elif "ERROR:" in line:
                                run_err_line = re.sub(r"^ERROR:\s*", "", line)

            rc = proc.wait()
            stop_watch.set()
            watcher.join(timeout=1)

            if job_store.is_cancelled(job_id):
                job_store.set_cancelled(job_id)
                return

            if paused_this_run or job_store.is_paused(job_id):
                # Wait until resumed, then re-run same strategy with --continue
                job.resume_event.wait()
                if job_store.is_cancelled(job_id):
                    job_store.set_cancelled(job_id)
                    return
                continue

            if rc == 0:
                if c_browser:
                    _last_working_browser = c_browser
                succeeded = True
                break

            if run_err_line:
                last_err_line = run_err_line

            # Try next strategy on auth/bot/403 errors or if initial cookie file failed
            strat_idx += 1
            if not _needs_auth_fallback(last_err_line) and strat_idx > 1:
                break

        if not succeeded:
            if direct_streams and (direct_streams.get("video") or direct_streams.get("audio")):
                shutil.rmtree(tmp_dir, ignore_errors=True)
                _run_direct_streams_job(
                    job_id,
                    direct_streams,
                    mode,
                    quality,
                    out_format,
                    bitrate,
                    output_dir,
                    stem,
                )
                return
            job_store.set_error(job_id, _friendly_ytdlp_error(last_err_line, bool(cookies_browser or cookies_file)))
            return

        files = [p for p in tmp_dir.iterdir() if p.is_file() and not p.name.endswith((".part", ".ytdl"))]
        if not files:
            job_store.set_error(job_id, "Download completed but no output file was produced.")
            return

        produced = max(files, key=lambda p: p.stat().st_size)
        ext = produced.suffix.lstrip(".") or (out_format or "mp4")
        final_path = _unique_dest_path(output_dir, stem, ext)

        job_store.set_progress(job_id, 97)
        shutil.move(str(produced), str(final_path))

        mime, _ = mimetypes.guess_type(str(final_path))
        job_store.set_job_metadata(job_id, destination_dir=str(final_path.parent))
        job_store.set_done(
            job_id,
            result=b"",
            filename=final_path.name,
            media_type=mime or "application/octet-stream",
        )
    except Exception as exc:
        if not job_store.is_cancelled(job_id):
            job_store.set_error(job_id, f"Download error: {exc}")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _ext_from_mime(mime: Optional[str], default_ext: str) -> str:
    m = (mime or "").lower()
    if "webm" in m:
        return "webm"
    if "mp4" in m:
        return "mp4" if default_ext == "mp4" else "m4a"
    return default_ext


def _download_direct_url(
    stream_url: str,
    dest_file: Path,
    aria2: Optional[str],
    job_id: str,
    pct_start: int,
    pct_end: int,
) -> None:
    if aria2:
        is_googlevideo = "googlevideo.com" in stream_url.lower()
        conns = "4" if is_googlevideo else "16"
        cmd = [
            aria2,
            "-x", conns,
            "-s", conns,
            "-k", "1M",
            "--allow-overwrite=true",
            "--summary-interval=1",
            "--console-log-level=notice",
            "--header=User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "--header=Referer: https://www.youtube.com/",
            "--header=Origin: https://www.youtube.com",
            "--header=Accept: */*",
            "-d", str(dest_file.parent),
            "-o", dest_file.name,
            stream_url,
        ]
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            **get_subprocess_kwargs(),
        )
        stop_watch = threading.Event()

        def _watch_aria2() -> None:
            while not stop_watch.is_set():
                if job_store.is_cancelled(job_id):
                    _kill_process_tree(proc)
                    return
                stop_watch.wait(0.2)

        watcher = threading.Thread(target=_watch_aria2, daemon=True)
        watcher.start()
        if proc.stdout is not None:
            for raw_line in proc.stdout:
                if job_store.is_cancelled(job_id):
                    break
                am = _ARIA2_PROG_RE.search(raw_line)
                if am:
                    dl_b = _unit_to_bytes(am.group(1), am.group(2))
                    tot_b = _unit_to_bytes(am.group(3), am.group(4))
                    pct_val = int(am.group(5))
                    spd_b = float(_unit_to_bytes(am.group(6), am.group(7)))
                    job_store.set_job_metadata(
                        job_id,
                        downloaded_bytes=dl_b,
                        total_bytes=tot_b,
                        speed_bps=spd_b,
                        phase="downloading",
                    )
                    if dl_b > 0 or pct_val > 0:
                        mapped = pct_start + int((pct_val / 100.0) * (pct_end - pct_start))
                        job_store.set_progress(job_id, min(pct_end, mapped))
        proc.wait()
        stop_watch.set()
        watcher.join(timeout=1)
        if job_store.is_cancelled(job_id):
            raise RuntimeError("Operation cancelled.")
        if proc.returncode == 0 and dest_file.exists() and dest_file.stat().st_size > 0:
            job_store.set_progress(job_id, pct_end)
            return

    import urllib.request
    req = urllib.request.Request(
        stream_url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Referer": "https://www.youtube.com/",
            "Origin": "https://www.youtube.com",
            "Accept": "*/*",
            "Accept-Encoding": "identity",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp, open(dest_file, "wb") as fh:
        total = int(resp.headers.get("Content-Length") or 0)
        read_bytes = 0
        last_t = time.monotonic()
        last_b = 0
        job_store.set_job_metadata(job_id, phase="downloading", total_bytes=total)
        while True:
            if job_store.is_cancelled(job_id):
                raise RuntimeError("Operation cancelled.")
            job = job_store.get_job(job_id)
            if job and job_store.is_paused(job_id):
                job.resume_event.wait()
                last_t = time.monotonic()
                last_b = read_bytes
                continue
            chunk = resp.read(256 * 1024)
            if not chunk:
                break
            fh.write(chunk)
            read_bytes += len(chunk)
            now = time.monotonic()
            dt = now - last_t
            spd = ((read_bytes - last_b) / dt) if dt >= 0.25 else 0.0
            if dt >= 0.25:
                last_t = now
                last_b = read_bytes
            meta_kwargs = {"downloaded_bytes": read_bytes, "total_bytes": total, "phase": "downloading"}
            if spd > 0:
                meta_kwargs["speed_bps"] = spd
            job_store.set_job_metadata(job_id, **meta_kwargs)
            if total > 0:
                pct = pct_start + int((read_bytes / total) * (pct_end - pct_start))
                job_store.set_progress(job_id, min(pct_end, pct))
    job_store.set_progress(job_id, pct_end)


def _run_direct_streams_job(
    job_id: str,
    direct_streams: dict,
    mode: str,
    quality: str,
    out_format: str,
    bitrate: str,
    output_dir: Path,
    stem: str,
) -> None:
    aria2 = find_aria2()
    ffmpeg = find_ffmpeg()
    tmp_dir = Path(tempfile.mkdtemp(prefix="toolceo_dl_"))

    try:
        job_store.set_progress(job_id, 0)
        output_dir.mkdir(parents=True, exist_ok=True)
        v_list = direct_streams.get("video") or []
        a_list = direct_streams.get("audio") or []

        best_audio = a_list[0] if a_list else None

        if mode == "audio":
            audio_src = best_audio if (best_audio and best_audio.get("url")) else (v_list[0] if v_list and v_list[0].get("url") else None)
            if not audio_src:
                job_store.set_error(job_id, "No audio stream available for this video.")
                return
            raw_ext = _ext_from_mime(audio_src.get("mime"), "m4a")
            raw_audio = tmp_dir / f"audio_raw.{raw_ext}"
            _download_direct_url(audio_src["url"], raw_audio, aria2, job_id, 10, 80)

            audio_fmt = out_format if out_format in _AUDIO_FORMATS else "mp3"
            q_kbps = bitrate if bitrate in _AUDIO_BITRATES else "320"
            final_path = _unique_dest_path(output_dir, stem, audio_fmt)

            if ffmpeg:
                job_store.set_progress(job_id, 88)
                ff_cmd = [ffmpeg, "-y", "-i", str(raw_audio), "-vn"]
                if audio_fmt in {"mp3", "aac", "ogg", "opus"}:
                    ff_cmd.extend(["-b:a", f"{q_kbps}k"])
                ff_cmd.append(str(final_path))
                proc = subprocess.run(ff_cmd, capture_output=True, text=True, **get_subprocess_kwargs())
                if proc.returncode != 0 or not final_path.exists():
                    raise RuntimeError("FFmpeg audio conversion failed.")
            else:
                shutil.move(str(raw_audio), str(final_path))
        else:
            if not v_list:
                job_store.set_error(job_id, "No video stream available for this link.")
                return
            chosen_video = v_list[0]
            if quality != "best" and quality.isdigit():
                target_h = int(quality)
                under = [v for v in v_list if int(v.get("height") or 0) <= target_h]
                if under:
                    chosen_video = under[0]

            vid_ext = _ext_from_mime(chosen_video.get("mime"), "mp4")
            raw_video = tmp_dir / f"video_raw.{vid_ext}"
            _download_direct_url(chosen_video["url"], raw_video, aria2, job_id, 10, 62)

            container = out_format if out_format in _VIDEO_CONTAINERS else "mp4"
            final_path = _unique_dest_path(output_dir, stem, container)

            if best_audio and best_audio.get("url") and ffmpeg and not chosen_video.get("hasAudio"):
                aud_ext = _ext_from_mime(best_audio.get("mime"), "m4a")
                raw_audio = tmp_dir / f"audio_raw.{aud_ext}"
                _download_direct_url(best_audio["url"], raw_audio, aria2, job_id, 65, 88)
                job_store.set_progress(job_id, 92)
                can_stream_copy = (
                    container == "mkv"
                    or (container == "mp4" and vid_ext == "mp4" and aud_ext == "m4a")
                    or (container == "webm" and vid_ext == "webm" and aud_ext == "webm")
                )
                if can_stream_copy:
                    ff_cmd = [
                        ffmpeg, "-y",
                        "-i", str(raw_video),
                        "-i", str(raw_audio),
                        "-c", "copy",
                        "-movflags", "+faststart",
                        str(final_path),
                    ]
                    proc = subprocess.run(ff_cmd, capture_output=True, text=True, **get_subprocess_kwargs())
                    if proc.returncode != 0 or not final_path.exists():
                        ff_cmd2 = [ffmpeg, "-y", "-i", str(raw_video), "-i", str(raw_audio), str(final_path)]
                        proc2 = subprocess.run(ff_cmd2, capture_output=True, text=True, **get_subprocess_kwargs())
                        if proc2.returncode != 0 or not final_path.exists():
                            raise RuntimeError("FFmpeg muxing failed.")
                else:
                    ff_cmd2 = [ffmpeg, "-y", "-i", str(raw_video), "-i", str(raw_audio)]
                    if container == "mp4":
                        ff_cmd2.extend(["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"])
                    ff_cmd2.append(str(final_path))
                    proc2 = subprocess.run(ff_cmd2, capture_output=True, text=True, **get_subprocess_kwargs())
                    if proc2.returncode != 0 or not final_path.exists():
                        raise RuntimeError("FFmpeg muxing failed.")
            elif vid_ext != container and ffmpeg:
                job_store.set_progress(job_id, 90)
                ff_cmd = [ffmpeg, "-y", "-i", str(raw_video), str(final_path)]
                proc = subprocess.run(ff_cmd, capture_output=True, text=True, **get_subprocess_kwargs())
                if proc.returncode != 0 or not final_path.exists():
                    raise RuntimeError("FFmpeg container conversion failed.")
            else:
                shutil.move(str(raw_video), str(final_path))

        mime, _ = mimetypes.guess_type(str(final_path))
        job_store.set_job_metadata(job_id, destination_dir=str(final_path.parent))
        job_store.set_done(
            job_id,
            result=b"",
            filename=final_path.name,
            media_type=mime or "application/octet-stream",
        )
    except Exception as exc:
        if job_store.is_cancelled(job_id):
            job_store.set_cancelled(job_id)
        else:
            job_store.set_error(job_id, f"Download failed: {exc}")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _mux_or_convert_sabr(
    ffmpeg: Optional[str],
    mode: str,
    out_format: str,
    bitrate: str,
    raw_video: Path,
    raw_audio: Path,
    video_mime: str,
    audio_mime: str,
    output_dir: Path,
    stem: str,
) -> Path:
    if mode == "audio":
        audio_fmt = out_format if out_format in _AUDIO_FORMATS else "mp3"
        q_kbps = bitrate if bitrate in _AUDIO_BITRATES else "320"
        final_path = _unique_dest_path(output_dir, stem, audio_fmt)
        if ffmpeg:
            ff_cmd = [ffmpeg, "-y", "-i", str(raw_audio), "-vn"]
            if audio_fmt in {"mp3", "aac", "ogg", "opus"}:
                ff_cmd.extend(["-b:a", f"{q_kbps}k"])
            ff_cmd.append(str(final_path))
            proc = subprocess.run(ff_cmd, capture_output=True, text=True, **get_subprocess_kwargs())
            if proc.returncode != 0 or not final_path.exists():
                raise RuntimeError("FFmpeg audio conversion failed.")
        else:
            shutil.move(str(raw_audio), str(final_path))
        return final_path

    container = out_format if out_format in _VIDEO_CONTAINERS else "mp4"
    final_path = _unique_dest_path(output_dir, stem, container)
    if not ffmpeg:
        shutil.move(str(raw_video), str(final_path))
        return final_path

    vm = (video_mime or "").lower()
    am = (audio_mime or "").lower()
    can_stream_copy = (
        container == "mkv"
        or (container == "mp4" and "mp4" in vm and "mp4" in am)
        or (container == "webm" and "webm" in vm and "webm" in am)
    )
    if can_stream_copy:
        ff_cmd = [
            ffmpeg, "-y",
            "-i", str(raw_video),
            "-i", str(raw_audio),
            "-c", "copy",
            "-movflags", "+faststart",
            str(final_path),
        ]
        proc = subprocess.run(ff_cmd, capture_output=True, text=True, **get_subprocess_kwargs())
        if proc.returncode == 0 and final_path.exists():
            return final_path

    ff_cmd2 = [ffmpeg, "-y", "-i", str(raw_video), "-i", str(raw_audio)]
    if container == "mp4":
        ff_cmd2.extend([
            "-c:v", "copy" if "mp4" in vm else "libx264",
            *([] if "mp4" in vm else ["-preset", "veryfast", "-crf", "20"]),
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
        ])
    ff_cmd2.append(str(final_path))
    proc2 = subprocess.run(ff_cmd2, capture_output=True, text=True, **get_subprocess_kwargs())
    if proc2.returncode != 0 or not final_path.exists():
        raise RuntimeError("FFmpeg muxing failed.")
    return final_path


def _run_sabr_bridge_job(
    job_id: str,
    sabr_bridge_url: str,
    url: str,
    mode: str,
    quality: str,
    out_format: str,
    bitrate: str,
    output_dir: Path,
    stem: str,
    cookies_browser: Optional[str] = None,
    cookies_file: Optional[str] = None,
    po_token: Optional[str] = None,
    visitor_data: Optional[str] = None,
    direct_streams: Optional[dict] = None,
) -> None:
    import urllib.request

    ffmpeg = find_ffmpeg()
    tmp_dir = Path(tempfile.mkdtemp(prefix="toolceo_sabr_"))
    try:
        job_store.set_job_metadata(job_id, phase="starting", speed_bps=0.0)
        job_store.set_progress(job_id, 0)
        output_dir.mkdir(parents=True, exist_ok=True)

        raw_video = tmp_dir / "video_raw.bin"
        raw_audio = tmp_dir / "audio_raw.bin"

        while True:
            if job_store.is_cancelled(job_id):
                job_store.set_cancelled(job_id)
                return

            job = job_store.get_job(job_id)
            if job and job_store.is_paused(job_id):
                job.resume_event.wait()
                if job_store.is_cancelled(job_id):
                    job_store.set_cancelled(job_id)
                    return
                continue

            payload = json.dumps({
                "url": url,
                "mode": mode,
                "quality": quality,
                "format": out_format,
                "video_path": str(raw_video),
                "audio_path": str(raw_audio),
            }).encode("utf-8")

            req = urllib.request.Request(
                f"{sabr_bridge_url.rstrip('/')}/sabr/download",
                data=payload,
                headers={"Content-Type": "application/json"},
                method="POST",
            )

            resp = urllib.request.urlopen(req, timeout=300)
            stop_watch = threading.Event()
            paused_this_run = False

            def _watch_sabr() -> None:
                nonlocal paused_this_run
                while not stop_watch.is_set():
                    if job_store.is_cancelled(job_id):
                        try:
                            resp.close()
                        except Exception:
                            pass
                        return
                    if job_store.is_paused(job_id):
                        paused_this_run = True
                        try:
                            resp.close()
                        except Exception:
                            pass
                        return
                    stop_watch.wait(0.2)

            watcher = threading.Thread(target=_watch_sabr, daemon=True)
            watcher.start()

            done_msg = None
            err_msg = None
            last_pct = 0
            try:
                for raw_line in resp:
                    if job_store.is_cancelled(job_id) or job_store.is_paused(job_id):
                        break
                    line = raw_line.decode("utf-8", errors="replace").strip()
                    if not line:
                        continue
                    try:
                        evt = json.loads(line)
                    except Exception:
                        continue
                    etype = evt.get("type")
                    if etype == "progress":
                        dl_b = int(evt.get("downloaded_bytes") or 0)
                        tot_b = int(evt.get("total_bytes") or 0)
                        spd_b = float(evt.get("speed_bps") or 0.0)
                        pct_val = int(evt.get("pct") or 0)
                        job_store.set_job_metadata(
                            job_id,
                            downloaded_bytes=dl_b,
                            total_bytes=tot_b,
                            speed_bps=spd_b,
                            phase="downloading" if dl_b > 0 else "starting",
                        )
                        mapped = max(last_pct, min(88, int(pct_val * 0.88)))
                        if mapped > last_pct:
                            last_pct = mapped
                            job_store.set_progress(job_id, mapped)
                    elif etype == "done":
                        done_msg = evt
                        break
                    elif etype == "error":
                        err_msg = evt.get("error") or "YouTube stream download failed."
                        break
            finally:
                stop_watch.set()
                try:
                    resp.close()
                except Exception:
                    pass
                watcher.join(timeout=1)

            if job_store.is_cancelled(job_id):
                job_store.set_cancelled(job_id)
                return

            if paused_this_run or job_store.is_paused(job_id):
                if job:
                    job.resume_event.wait()
                if job_store.is_cancelled(job_id):
                    job_store.set_cancelled(job_id)
                    return
                continue

            if done_msg:
                job_store.set_job_metadata(job_id, phase="processing", speed_bps=0.0)
                job_store.set_progress(job_id, 92)
                final_path = _mux_or_convert_sabr(
                    ffmpeg,
                    mode,
                    out_format,
                    bitrate,
                    raw_video,
                    raw_audio,
                    done_msg.get("video_mime") or "",
                    done_msg.get("audio_mime") or "",
                    output_dir,
                    stem,
                )
                mime, _ = mimetypes.guess_type(str(final_path))
                job_store.set_job_metadata(job_id, destination_dir=str(final_path.parent))
                job_store.set_done(
                    job_id,
                    result=b"",
                    filename=final_path.name,
                    media_type=mime or "application/octet-stream",
                )
                return

            # SABR bridge failed; fall back to yt-dlp if available
            if find_ytdlp():
                shutil.rmtree(tmp_dir, ignore_errors=True)
                _run_download_job(
                    job_id, url, mode, quality, out_format, bitrate,
                    output_dir, stem, cookies_browser, cookies_file,
                    po_token, visitor_data, direct_streams,
                )
                return
            job_store.set_error(job_id, err_msg or "YouTube download failed.")
            return
    except Exception as exc:
        if job_store.is_cancelled(job_id):
            job_store.set_cancelled(job_id)
            return
        if find_ytdlp():
            shutil.rmtree(tmp_dir, ignore_errors=True)
            _run_download_job(
                job_id, url, mode, quality, out_format, bitrate,
                output_dir, stem, cookies_browser, cookies_file,
                po_token, visitor_data, direct_streams,
            )
            return
        job_store.set_error(job_id, f"Download error: {exc}")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@router.post("/start", summary="Start background video/audio download")
async def start_download(req: StartDownloadRequest):
    is_youtube = bool(re.search(r"(?:youtube\.com|youtu\.be)/", req.url or "", re.IGNORECASE))
    ytdlp = find_ytdlp()
    if not ytdlp and not req.direct_streams and not (is_youtube and req.sabr_bridge_url):
        raise HTTPException(
            status_code=503,
            detail="Downloader Module is not installed. Please install it from Modules.",
        )

    url = _validate_url(req.url)
    mode = "audio" if req.mode == "audio" else "video"
    quality = (req.quality or "best").strip().lower()
    out_format = (req.format or ("mp3" if mode == "audio" else "mp4")).strip().lower()
    bitrate = (req.bitrate or "320").strip()

    dest_dir = Path(req.output_dir).expanduser() if (req.output_dir or "").strip() else _default_downloads_dir()
    stem = _sanitize_filename(req.filename or "", "download")
    browser = _normalize_browser(req.cookies_browser) or _last_working_browser
    cookies_file = _valid_cookies_file(req.cookies_file)

    job = job_store.create_job()
    job_store.set_job_metadata(job.id, destination_dir=str(dest_dir))
    # Prefer the installed yt-dlp engine for YouTube. It already handles the
    # current player clients, retries, fragments, cookies, and ffmpeg muxing.
    # SABR remains a fallback for environments where yt-dlp is unavailable.
    if is_youtube and req.sabr_bridge_url and not cookies_file and not ytdlp:
        job_executor.submit(
            _run_sabr_bridge_job,
            job.id,
            req.sabr_bridge_url,
            url,
            mode,
            quality,
            out_format,
            bitrate,
            dest_dir,
            stem,
            browser,
            cookies_file,
            req.po_token,
            req.visitor_data,
            req.direct_streams,
        )
    elif ytdlp:
        job_executor.submit(
            _run_download_job,
            job.id,
            url,
            mode,
            quality,
            out_format,
            bitrate,
            dest_dir,
            stem,
            browser,
            cookies_file,
            req.po_token,
            req.visitor_data,
            req.direct_streams,
        )
    elif req.direct_streams and (req.direct_streams.get("video") or req.direct_streams.get("audio")):
        job_executor.submit(
            _run_direct_streams_job,
            job.id,
            req.direct_streams,
            mode,
            quality,
            out_format,
            bitrate,
            dest_dir,
            stem,
        )
    else:
        job_executor.submit(
            _run_download_job,
            job.id,
            url,
            mode,
            quality,
            out_format,
            bitrate,
            dest_dir,
            stem,
            browser,
            cookies_file,
        )
    return JSONResponse({"job_id": job.id, "output_dir": str(dest_dir)}, status_code=202)


@router.post("/pause/{job_id}", summary="Pause an active download job")
async def pause_download(job_id: str):
    ok = job_store.pause_job(job_id)
    return JSONResponse({"ok": ok, "paused": job_store.is_paused(job_id)})


@router.post("/resume/{job_id}", summary="Resume a paused download job")
async def resume_download(job_id: str):
    ok = job_store.resume_job(job_id)
    return JSONResponse({"ok": ok, "paused": job_store.is_paused(job_id)})
