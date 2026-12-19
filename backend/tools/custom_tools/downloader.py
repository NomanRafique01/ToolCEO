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
import json
import mimetypes
import os
import re
import shutil
import subprocess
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
_PROG_RE = re.compile(r"TOOLCEO_PROG:\s*([0-9]+(?:\.[0-9]+)?)%")
_STD_PROG_RE = re.compile(r"\[download\]\s+([0-9]+(?:\.[0-9]+)?)%")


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
    return any(tok in lower for tok in ("sign in to confirm", "login required", "cookies", "private", "403", "429"))


def _friendly_ytdlp_error(raw: str, has_cookies: bool) -> str:
    msg = re.sub(r"^ERROR:\s*", "", (raw or "").strip())
    msg = msg.replace("\ufffd", "'")
    lower = msg.lower()
    if "could not copy" in lower and "cookie database" in lower:
        return "This site requires browser sign-in, and your browser's cookie database is currently locked. Close your browser (or sign in using Firefox) and try again."
    if "sign in to confirm" in lower or "login required" in lower or "cookies" in lower:
        return "This site requires an active browser sign-in. Sign in to the site in Firefox (or close Chrome/Edge so cookies can be read) and try again."
    return msg or "Could not detect media from this link."


def _valid_cookies_file(cookies_file: Optional[str]) -> Optional[str]:
    if not cookies_file:
        return None
    p = Path(cookies_file)
    if p.is_file() and p.stat().st_size > 0:
        return str(p)
    return None


def _run_probe_cmd(
    ytdlp: str,
    url: str,
    browser: Optional[str] = None,
    cookies_file: Optional[str] = None,
    po_token: Optional[str] = None,
    visitor_data: Optional[str] = None,
) -> subprocess.CompletedProcess:
    cmd = [
        ytdlp,
        "--dump-single-json",
        "--no-playlist",
        "--no-warnings",
        "--skip-download",
        "--socket-timeout", "12",
    ]
    if cookies_file:
        cmd.extend(["--cookies", cookies_file])
    elif browser:
        cmd.extend(["--cookies-from-browser", browser])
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
    ytdlp = find_ytdlp()
    if not ytdlp:
        raise HTTPException(
            status_code=503,
            detail="Downloader Module is not installed. Please install it from Modules.",
        )

    url = _validate_url(req.url)
    browser = _normalize_browser(req.cookies_browser)
    cookies_file = _valid_cookies_file(req.cookies_file)

    try:
        proc = await asyncio.to_thread(
            _run_probe_cmd, ytdlp, url, browser, cookies_file, req.po_token, req.visitor_data
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="Link detection timed out. Please try again.")
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not launch yt-dlp: {exc}")

    if proc.returncode != 0:
        err_lines = [ln.strip() for ln in (proc.stderr or "").splitlines() if ln.strip()]
        raw_err = err_lines[-1] if err_lines else ""
        if _needs_auth_fallback(raw_err):
            return JSONResponse(
                status_code=401,
                content={
                    "detail": "Sign-in check triggered.",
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
    })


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
    ytdlp = find_ytdlp()
    if not ytdlp:
        job_store.set_error(job_id, "Downloader Module is not installed.")
        return

    aria2 = find_aria2()
    ffmpeg = find_ffmpeg()

    tmp_dir = Path(tempfile.mkdtemp(prefix="toolceo_dl_"))
    proc: subprocess.Popen | None = None

    try:
        job_store.set_progress(job_id, 5)
        output_dir.mkdir(parents=True, exist_ok=True)
        out_tmpl = str(tmp_dir / "media.%(ext)s")

        cmd = [
            ytdlp,
            "--no-playlist",
            "--no-warnings",
            "--newline",
            "--progress",
            "--progress-template", "download:TOOLCEO_PROG:%(progress._percent_str)s",
            "--concurrent-fragments", "16",
            "--retries", "5",
            "--fragment-retries", "5",
            "-o", out_tmpl,
        ]

        if ffmpeg:
            cmd.extend(["--ffmpeg-location", str(Path(ffmpeg).parent)])

        if cookies_file:
            cmd.extend(["--cookies", cookies_file])
        elif cookies_browser:
            cmd.extend(["--cookies-from-browser", cookies_browser])

        if po_token:
            yt_args = [f"po_token=web.gvs+{po_token}"]
            if visitor_data:
                yt_args.append(f"visitor_data={visitor_data}")
            cmd.extend(["--extractor-args", "youtube:" + ";".join(yt_args)])

        if aria2:
            cmd.extend([
                "--downloader", aria2,
                "--downloader-args", "aria2c:-x 16 -s 16 -k 1M --summary-interval=0",
            ])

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
                        f"bestvideo[height<={h}][ext=mp4]+bestaudio[ext=m4a]/"
                        f"bestvideo[height<={h}]+bestaudio/best[height<={h}]/best"
                    )
                else:
                    fmt_expr = f"bestvideo[height<={h}]+bestaudio/best[height<={h}]/best"
            else:
                if container == "mp4":
                    fmt_expr = "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best"
                else:
                    fmt_expr = "bestvideo+bestaudio/best"
            cmd.extend([
                "-f", fmt_expr,
                "--merge-output-format", container,
            ])

        cmd.append(url)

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

        # Watch cancel_event in background so cancellation kills subprocess immediately
        stop_watch = threading.Event()

        def _watch_cancel() -> None:
            while not stop_watch.is_set():
                if job_store.is_cancelled(job_id):
                    _kill_process_tree(proc)
                    return
                stop_watch.wait(0.25)

        watcher = threading.Thread(target=_watch_cancel, daemon=True)
        watcher.start()

        last_err_line = ""
        last_pct = 5
        if proc.stdout is not None:
            for raw_line in proc.stdout:
                if job_store.is_cancelled(job_id):
                    break
                line = raw_line.strip()
                if not line:
                    continue
                m = _PROG_RE.search(line) or _STD_PROG_RE.search(line)
                if m:
                    try:
                        pct = int(float(m.group(1)))
                        mapped = max(last_pct, min(92, 5 + int(pct * 0.87)))
                        if mapped > last_pct:
                            last_pct = mapped
                            job_store.set_progress(job_id, mapped)
                    except ValueError:
                        pass
                elif "[Merger]" in line or "[ExtractAudio]" in line or "[Fixup" in line:
                    job_store.set_progress(job_id, 94)
                elif "ERROR:" in line:
                    last_err_line = re.sub(r"^ERROR:\s*", "", line)

        rc = proc.wait()
        stop_watch.set()

        if job_store.is_cancelled(job_id):
            job_store.set_cancelled(job_id)
            return

        if rc != 0:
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
            "--summary-interval=0",
            "--console-log-level=error",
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
            **get_subprocess_kwargs(),
        )
        while proc.poll() is None:
            if job_store.is_cancelled(job_id):
                _kill_process_tree(proc)
                raise RuntimeError("Operation cancelled.")
            time.sleep(0.25)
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
        while True:
            if job_store.is_cancelled(job_id):
                raise RuntimeError("Operation cancelled.")
            chunk = resp.read(256 * 1024)
            if not chunk:
                break
            fh.write(chunk)
            read_bytes += len(chunk)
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
        job_store.set_progress(job_id, 5)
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


@router.post("/start", summary="Start background video/audio download")
async def start_download(req: StartDownloadRequest):
    if not find_ytdlp() and not req.direct_streams:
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
    # Use yt-dlp whenever the module is available. A guest/browser capture can
    # contain only the currently selected stream, while yt-dlp can resolve the
    # exact height requested by the user. _run_download_job already falls back
    # to direct streams if its extraction fails.
    if find_ytdlp():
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
