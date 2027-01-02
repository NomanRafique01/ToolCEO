"""
slice_cutter.py
Slice Cutter API — session-based image crop-and-collect tool.

Routes (all prefixed /api in main.py):
  POST   /slice-cutter/session              upload image → sessionId + meta
  GET    /slice-cutter/sessions/{id}        session info + asset list
  GET    /slice-cutter/sessions/{id}/source serve original image bytes
  DELETE /slice-cutter/sessions/{id}        delete session
  POST   /slice-cutter/extract              crop a rectangle → PNG asset
  DELETE /slice-cutter/sessions/{id}/assets/{aid}  remove one asset
  GET    /slice-cutter/sessions/{id}/export ZIP of all extracted assets
"""

import io
import json
import re
import uuid
import time
from typing import Dict, Optional

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel

from PIL import Image, ImageChops, ImageDraw, ImageOps

# ── Limits ────────────────────────────────────────────────────────────────────
MAX_BYTES    = 20 * 1024 * 1024   # 20 MB
MAX_DIM      = 12_000             # px per side
MAX_PIXELS   = 40_000_000         # total pixels
MAX_SESSIONS = 8
MAX_ASSETS   = 100
MIN_CROP_PX  = 4

SUPPORTED_FORMATS = {"png", "jpeg", "webp"}

# ── In-memory session store ────────────────────────────────────────────────────
# { session_id: SessionDict }
_sessions: Dict[str, dict] = {}

router = APIRouter(prefix="/slice-cutter", tags=["Slice Cutter"])


# ─────────────────────────────────────────────────────────────────────────────
# Internal helpers
# ─────────────────────────────────────────────────────────────────────────────

def _error(status: int, code: str, message: str):
    raise HTTPException(status_code=status, detail={"code": code, "error": message})


def _get_session(session_id: str) -> dict:
    if not session_id:
        _error(400, "NO_IMAGE", "Upload an image before extracting.")
    s = _sessions.get(session_id)
    if not s:
        _error(404, "SESSION_NOT_FOUND",
               "This image session is no longer available. Upload the image again.")
    return s


def _prepare_image(data: bytes) -> dict:
    if len(data) > MAX_BYTES:
        _error(413, "TOO_LARGE", "Image file is larger than 20 MB.")

    try:
        img = Image.open(io.BytesIO(data))
        img.verify()                        # catch truncated / corrupt files
        img = Image.open(io.BytesIO(data))  # re-open after verify() (it consumes the cursor)
    except Exception:
        _error(400, "CORRUPT_IMAGE", "This file could not be read as an image. It may be corrupt.")

    fmt = (img.format or "").lower()
    if fmt == "jpg":
        fmt = "jpeg"
    if fmt not in SUPPORTED_FORMATS:
        _error(415, "UNSUPPORTED_FORMAT",
               "Unsupported image format. Upload a PNG, JPEG, or WebP file.")

    w, h = img.size
    if w > MAX_DIM or h > MAX_DIM or w * h > MAX_PIXELS:
        _error(413, "TOO_LARGE",
               f"Image is too large. Maximum size is {MAX_DIM}×{MAX_DIM} and "
               f"{MAX_PIXELS:,} pixels.")

    # Apply EXIF orientation if present (all 8 orientations, strips tag)
    try:
        img = ImageOps.exif_transpose(img)
        w, h = img.size
    except Exception:
        pass  # EXIF rotation is best-effort

    # Re-encode to canonical format for storage
    buf = io.BytesIO()
    if fmt == "jpeg":
        rgb = img.convert("RGB")
        rgb.save(buf, format="JPEG", quality=100, subsampling=0)
    elif fmt == "webp":
        img.save(buf, format="WEBP", lossless=True)
    else:
        img.save(buf, format="PNG")

    has_alpha = img.mode in ("RGBA", "LA", "PA") or \
                (img.mode == "P" and img.info.get("transparency") is not None)

    return {
        "buffer": buf.getvalue(),
        "width": w,
        "height": h,
        "format": fmt,
        "has_alpha": has_alpha,
    }


def _prune_sessions():
    """Keep at most MAX_SESSIONS entries; evict oldest first."""
    if len(_sessions) >= MAX_SESSIONS:
        ordered = sorted(_sessions.values(), key=lambda s: s["created_at"])
        while len(_sessions) >= MAX_SESSIONS and ordered:
            evict = ordered.pop(0)
            _sessions.pop(evict["id"], None)


def _export_filename(index: int) -> str:
    return f"asset-{str(index + 1).zfill(3)}.png"


def _sanitize_asset_filename(name: Optional[str], fallback: str) -> str:
    raw = (name or "").replace("\\", "/").split("/")[-1].strip()
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", raw).strip(" .")
    if not cleaned:
        return fallback
    if not cleaned.lower().endswith(".png"):
        cleaned = f"{cleaned}.png"
    return cleaned


class RenameAssetRequest(BaseModel):
    filename: str


def _list_assets(session: dict) -> list:
    ordered = sorted(session["assets"], key=lambda a: a["sequence"])
    return [
        {
            "id": a["id"],
            "sequence": a["sequence"],
            "filename": a.get("filename") or _export_filename(i),
            "width": a["width"],
            "height": a["height"],
            "method": a["method"],
            "warning": a.get("warning"),
        }
        for i, a in enumerate(ordered)
    ]


def _clamp_rect(x, y, w, h, img_w, img_h) -> Optional[dict]:
    """Clamp a rectangle to image bounds. Returns None if degenerate."""
    try:
        x, y, w, h = float(x), float(y), float(w), float(h)
    except (TypeError, ValueError):
        return None
    if w < 0:
        x, w = x + w, -w
    if h < 0:
        y, h = y + h, -h
    x, y, w, h = int(x), int(y), int(w), int(h)
    if x < 0:
        w += x; x = 0
    if y < 0:
        h += y; y = 0
    if x > img_w:
        x = img_w
    if y > img_h:
        y = img_h
    if x + w > img_w:
        w = img_w - x
    if y + h > img_h:
        h = img_h - y
    if w < 0:
        w = 0
    if h < 0:
        h = 0
    return {"x": x, "y": y, "width": w, "height": h}


# ─────────────────────────────────────────────────────────────────────────────
# Routes
# ─────────────────────────────────────────────────────────────────────────────

def _safe_stem(filename: Optional[str]) -> str:
    raw = (filename or "").replace("\\", "/").split("/")[-1]
    stem = raw.rsplit(".", 1)[0] if "." in raw else raw
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._-")
    return cleaned or "slice-cutter"


@router.post("/session", status_code=201)
async def create_session(image: UploadFile = File(...)):
    data = await image.read()
    if not data:
        _error(400, "NO_IMAGE", "Choose an image file to upload.")

    prepared = _prepare_image(data)
    _prune_sessions()

    session = {
        "id": str(uuid.uuid4()),
        "image_stem": _safe_stem(image.filename),
        "buffer": prepared["buffer"],
        "width": prepared["width"],
        "height": prepared["height"],
        "format": prepared["format"],
        "has_alpha": prepared["has_alpha"],
        "assets": [],
        "next_sequence": 1,
        "created_at": time.time(),
    }
    _sessions[session["id"]] = session

    return {
        "sessionId": session["id"],
        "width": session["width"],
        "height": session["height"],
        "format": session["format"],
        "hasAlpha": session["has_alpha"],
    }


@router.get("/sessions/{session_id}")
async def get_session_info(session_id: str):
    s = _get_session(session_id)
    return {
        "sessionId": s["id"],
        "width": s["width"],
        "height": s["height"],
        "format": s["format"],
        "hasAlpha": s["has_alpha"],
        "assets": _list_assets(s),
    }


@router.get("/sessions/{session_id}/source")
async def get_source(session_id: str):
    s = _get_session(session_id)
    fmt = s["format"]
    content_type = "image/png" if fmt == "png" else \
                   "image/jpeg" if fmt == "jpeg" else "image/webp"
    return Response(
        content=s["buffer"],
        media_type=content_type,
        headers={"Cache-Control": "no-store"},
    )


@router.delete("/sessions/{session_id}", status_code=204)
async def delete_session(session_id: str):
    _sessions.pop(session_id, None)
    return Response(status_code=204)


def _polygon_area(pts: list) -> float:
    """Shoelace formula for polygon area."""
    n = len(pts)
    if n < 3:
        return 0.0
    s = 0.0
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        s += x1 * y2 - x2 * y1
    return abs(s) * 0.5


def _extract_rect(src_img: Image.Image, body: dict, img_w: int, img_h: int) -> tuple:
    rect = _clamp_rect(
        body.get("x", 0), body.get("y", 0),
        body.get("width", 0), body.get("height", 0),
        img_w, img_h,
    )
    if not rect or rect["width"] < 1 or rect["height"] < 1:
        _error(400, "BAD_RECT", "Selection is outside the image.")
    if rect["width"] < MIN_CROP_PX or rect["height"] < MIN_CROP_PX:
        _error(400, "TINY_SELECTION", "Selection is too small. Drag a larger rectangle.")

    box = (rect["x"], rect["y"], rect["x"] + rect["width"], rect["y"] + rect["height"])
    cropped = src_img.crop(box).convert("RGBA")
    out = io.BytesIO()
    cropped.save(out, format="PNG")
    return out.getvalue(), rect["width"], rect["height"]


def _extract_draw_cut(src_img: Image.Image, body: dict, img_w: int, img_h: int) -> tuple:
    raw_pts = body.get("points")
    if not isinstance(raw_pts, list) or len(raw_pts) < 3:
        _error(400, "BAD_POLYGON", "Draw a closed boundary around an asset to cut.")

    pts = []
    for p in raw_pts:
        if not isinstance(p, dict):
            continue
        try:
            px = max(0.0, min(float(img_w), float(p.get("x", 0))))
            py = max(0.0, min(float(img_h), float(p.get("y", 0))))
            pts.append((px, py))
        except (TypeError, ValueError):
            continue

    if len(pts) < 3:
        _error(400, "BAD_POLYGON", "Draw a closed boundary around an asset to cut.")

    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    min_x = max(0, int(min(xs)))
    min_y = max(0, int(min(ys)))
    max_x = min(img_w, int(-(-max(xs) // 1)))  # ceil
    max_y = min(img_h, int(-(-max(ys) // 1)))  # ceil
    w = max_x - min_x
    h = max_y - min_y

    if w < MIN_CROP_PX or h < MIN_CROP_PX or _polygon_area(pts) < (MIN_CROP_PX * MIN_CROP_PX):
        _error(400, "TINY_SELECTION", "Draw a larger closed area around an asset.")

    cropped = src_img.crop((min_x, min_y, max_x, max_y)).convert("RGBA")
    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    shifted = [(px - min_x, py - min_y) for px, py in pts]
    draw.polygon(shifted, fill=255)

    alpha = ImageChops.darker(cropped.getchannel("A"), mask)
    cropped.putalpha(alpha)

    out = io.BytesIO()
    cropped.save(out, format="PNG")
    return out.getvalue(), w, h


@router.post("/extract")
async def extract(request: Request):
    body = await request.json()
    session_id = body.get("sessionId", "")
    s = _get_session(session_id)

    mode = body.get("mode", "rectangular-crop")
    if mode not in ("rectangular-crop", "draw-cut"):
        _error(400, "BAD_MODE", "Choose Rectangular Cut or Draw Cut.")

    try:
        src_img = Image.open(io.BytesIO(s["buffer"]))
        if mode == "draw-cut":
            png_bytes, out_w, out_h = _extract_draw_cut(src_img, body, s["width"], s["height"])
        else:
            png_bytes, out_w, out_h = _extract_rect(src_img, body, s["width"], s["height"])
    except HTTPException:
        raise
    except Exception as exc:
        _error(500, "ENCODE_FAILED", f"Could not encode the cropped image: {exc}")

    if len(s["assets"]) >= MAX_ASSETS:
        _error(400, "TOO_MANY_ASSETS",
               "This session already has 100 assets. Delete some or upload a new image.")

    asset = {
        "id": str(uuid.uuid4()),
        "sequence": s["next_sequence"],
        "png": png_bytes,
        "width": out_w,
        "height": out_h,
        "method": mode,
        "warning": None,
        "created_at": time.time(),
    }
    s["assets"].append(asset)
    s["next_sequence"] += 1

    index = sorted(s["assets"], key=lambda a: a["sequence"]).index(asset)
    filename = _export_filename(index)

    headers = {
        "X-Asset-Id": asset["id"],
        "X-Asset-Width": str(asset["width"]),
        "X-Asset-Height": str(asset["height"]),
        "X-Asset-Method": asset["method"],
        "X-Asset-Filename": filename,
        "X-Asset-Sequence": str(asset["sequence"]),
        "Cache-Control": "no-store",
        "Access-Control-Expose-Headers": (
            "X-Asset-Id, X-Asset-Width, X-Asset-Height, "
            "X-Asset-Method, X-Asset-Filename, X-Asset-Sequence, X-Asset-Warning"
        ),
    }
    if asset.get("warning"):
        headers["X-Asset-Warning"] = asset["warning"]

    return Response(content=png_bytes, media_type="image/png", headers=headers)


@router.patch("/sessions/{session_id}/assets/{asset_id}")
async def rename_asset(session_id: str, asset_id: str, req: RenameAssetRequest):
    s = _get_session(session_id)
    ordered = sorted(s["assets"], key=lambda a: a["sequence"])
    idx = next((i for i, a in enumerate(ordered) if a["id"] == asset_id), None)
    if idx is None:
        _error(404, "ASSET_NOT_FOUND", "That asset is not in the collection.")
    asset = ordered[idx]
    asset["filename"] = _sanitize_asset_filename(req.filename, _export_filename(idx))
    return {"id": asset["id"], "filename": asset["filename"]}


@router.delete("/sessions/{session_id}/assets/{asset_id}", status_code=204)
async def delete_asset(session_id: str, asset_id: str):
    s = _get_session(session_id)
    idx = next((i for i, a in enumerate(s["assets"]) if a["id"] == asset_id), None)
    if idx is None:
        _error(404, "ASSET_NOT_FOUND", "That asset is not in the collection.")
    s["assets"].pop(idx)
    return Response(status_code=204)


@router.get("/sessions/{session_id}/export")
async def export_zip(session_id: str):
    import zipfile

    s = _get_session(session_id)
    ordered = sorted(s["assets"], key=lambda a: a["sequence"])
    if not ordered:
        _error(400, "EMPTY_COLLECTION",
               "There are no extracted assets to download.")

    zip_buf = io.BytesIO()
    used_names: set[str] = set()
    with zipfile.ZipFile(zip_buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for i, asset in enumerate(ordered):
            name = _sanitize_asset_filename(asset.get("filename"), _export_filename(i))
            if name in used_names:
                stem = name[:-4] if name.lower().endswith(".png") else name
                suffix = 2
                while f"{stem} ({suffix}).png" in used_names:
                    suffix += 1
                name = f"{stem} ({suffix}).png"
            used_names.add(name)
            zf.writestr(name, asset["png"])

    zip_bytes = zip_buf.getvalue()
    zip_filename = f"{s.get('image_stem') or 'slice-cutter'}_assets.zip"
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{zip_filename}"',
            "Access-Control-Expose-Headers": "Content-Disposition",
            "Cache-Control": "no-store",
        },
    )
