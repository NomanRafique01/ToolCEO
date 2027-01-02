"""
Add Pages to PDF engine.

Registered tool skeleton (frontend id: 'add-pages', muted-grey card).
The full page-insertion engine is implemented in the next milestone; this
module already exposes the complete, finalised engine surface so the
router, job executor and frontend can be wired against it now.

Planned surface (final)
----------------------
get_pdf_info(data, password)
    Return page count + first-page thumbnail for a PDF (same contract as
    the merger/rotate engines).  IMPLEMENTED.

add_pages(target, sources, insert_index, blank_pages, output_name)
    Build a new PDF from *target* with additional pages inserted at
    *insert_index*:

      * sources         : list of (raw_bytes, password, page_numbers) page
                           sources taken from other PDFs
      * blank_pages     : number of blank pages (matching target page size)
                           to insert before the source pages
      * insert_index    : 0-based position in the target document

    Returns the raw bytes of the resulting PDF.

    STATUS: placeholder — raises ValueError("coming soon") until the
    PyMuPDF insert_pdf implementation lands.
"""

from __future__ import annotations

import base64
import io
from typing import Optional, Sequence, Tuple

import fitz  # PyMuPDF


# ---------------------------------------------------------------------------
# Internal helpers (same pattern as merger/engine.py)
# ---------------------------------------------------------------------------

def _open_bytes(data: bytes, password: Optional[str] = None) -> fitz.Document:
    """Open a PDF from raw bytes, optionally unlocking it with *password*."""
    doc = fitz.open(stream=data, filetype="pdf")
    if doc.needs_pass:
        if not password:
            raise ValueError(
                "This PDF is password-protected. Supply a password to include it."
            )
        if not doc.authenticate(password):
            raise ValueError("Incorrect password for encrypted PDF.")
    return doc


def _to_bytes(doc: fitz.Document) -> bytes:
    """Serialise a fitz Document to bytes, then close it."""
    buf = io.BytesIO()
    doc.save(
        buf,
        garbage=4,
        deflate=True,
        clean=True,
    )
    doc.close()
    buf.seek(0)
    return buf.read()


# ---------------------------------------------------------------------------
# Implemented: preview helper used by the frontend queue
# ---------------------------------------------------------------------------

def get_pdf_info(data: bytes, password: Optional[str] = None) -> dict:
    """
    Return page count and a base64 JPEG thumbnail of the first page.

    Same contract as merger.get_pdf_info so the frontend file cards in the
    Add Pages queue can preview a PDF as soon as it is picked.
    """
    doc = _open_bytes(data, password)
    try:
        page = doc.load_page(0)
        pix = page.get_pixmap(matrix=fitz.Matrix(0.5, 0.5))
        thumb = base64.b64encode(pix.tobytes("jpg")).decode("ascii")
        return {"page_count": doc.page_count, "thumbnail": f"data:image/jpeg;base64,{thumb}"}
    finally:
        doc.close()


# ---------------------------------------------------------------------------
# Placeholder: page insertion (next milestone)
# ---------------------------------------------------------------------------

def _hex_to_rgb01(hex_color: str) -> tuple[float, float, float]:
    """Convert '#RRGGBB' hex string to 0..1 RGB tuple for PyMuPDF."""
    s = str(hex_color or "#111827").strip().lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    if len(s) != 6:
        return (0.07, 0.09, 0.15)
    try:
        r = int(s[0:2], 16) / 255.0
        g = int(s[2:4], 16) / 255.0
        b = int(s[4:6], 16) / 255.0
        return (r, g, b)
    except ValueError:
        return (0.07, 0.09, 0.15)


def _format_page_number(design: str, num: int, total: int) -> str:
    if design == "page_x":
        return f"Page {num}"
    if design == "page_x_of_y":
        return f"Page {num} of {total}"
    if design == "x_slash_y":
        return f"{num} / {total}"
    if design == "bracket":
        return f"[ {num} ]"
    if design == "dash":
        return f"— {num} —"
    return str(num)


def _replace_tokens(text: str, num: int, total: int) -> str:
    if not text:
        return ""
    return (
        str(text)
        .replace("{page}", str(num))
        .replace("{n}", str(num))
        .replace("{total}", str(total))
    )


def add_page_numbers(
    pdf_bytes: bytes,
    number_design: str = "plain",
    hf_theme: str = "none",
    header_text: str = "",
    footer_text: str = "",
    font_family: str = "helv",
    font_size: int = 12,
    color: str = "#111827",
    opacity: float = 0.95,
    x_pct: float = 50.0,
    y_pct: float = 94.0,
    start_number: int = 1,
    skip_first: bool = False,
) -> bytes:
    """Stamp customizable page numbers and optional header/footer themes onto a PDF."""
    doc = _open_bytes(pdf_bytes)
    try:
        total_pages = doc.page_count
        fontname = font_family if font_family in ("helv", "times", "cour") else "helv"
        fsize = max(8, min(72, int(font_size or 12)))
        rgb = _hex_to_rgb01(color)
        alpha = max(0.1, min(1.0, float(opacity if opacity is not None else 0.95)))
        xp = max(2.0, min(98.0, float(x_pct if x_pct is not None else 50.0)))
        yp = max(2.0, min(98.0, float(y_pct if y_pct is not None else 94.0)))
        start_num = max(1, int(start_number or 1))

        for idx in range(total_pages):
            if skip_first and idx == 0:
                continue

            page = doc.load_page(idx)
            rect = page.rect
            pw, ph = rect.width, rect.height
            display_num = start_num + idx

            # 1) Header / Footer theme graphics & text
            if hf_theme and hf_theme != "none":
                margin_x = max(28.0, pw * 0.06)
                top_y = max(28.0, ph * 0.055)
                bot_y = ph - max(28.0, ph * 0.055)
                shape = page.new_shape()

                if hf_theme == "classic_rule":
                    shape.draw_line(fitz.Point(margin_x, top_y), fitz.Point(pw - margin_x, top_y))
                    shape.draw_line(fitz.Point(margin_x, bot_y), fitz.Point(pw - margin_x, bot_y))
                    shape.finish(color=rgb, width=0.8, stroke_opacity=alpha * 0.45)
                elif hf_theme == "minimal_bar":
                    shape.draw_line(fitz.Point(margin_x, bot_y), fitz.Point(pw - margin_x, bot_y))
                    shape.finish(color=rgb, width=1.6, stroke_opacity=alpha * 0.65)
                elif hf_theme == "accent_band":
                    band_h = max(22.0, ph * 0.036)
                    shape.draw_rect(fitz.Rect(0, 0, pw, band_h))
                    shape.draw_rect(fitz.Rect(0, ph - band_h, pw, ph))
                    shape.finish(color=None, fill=rgb, fill_opacity=alpha * 0.12)
                elif hf_theme == "boxed_footer":
                    box_rect = fitz.Rect(margin_x, bot_y - 6, pw - margin_x, ph - 14)
                    shape.draw_rect(box_rect)
                    shape.finish(color=rgb, fill=rgb, width=0.8, stroke_opacity=alpha * 0.45, fill_opacity=alpha * 0.06)
                elif hf_theme == "academic":
                    shape.draw_line(fitz.Point(margin_x, top_y), fitz.Point(pw - margin_x, top_y))
                    shape.finish(color=rgb, width=1.1, stroke_opacity=alpha * 0.6)

                shape.commit()

                hf_size = max(8.5, fsize * 0.85)
                htxt = _replace_tokens(header_text, display_num, total_pages)
                ftxt = _replace_tokens(footer_text, display_num, total_pages)
                if htxt:
                    page.insert_text(
                        fitz.Point(margin_x, top_y - 7),
                        htxt,
                        fontname=fontname,
                        fontsize=hf_size,
                        color=rgb,
                        fill_opacity=alpha * 0.8,
                    )
                if ftxt:
                    page.insert_text(
                        fitz.Point(margin_x, bot_y + hf_size + 4),
                        ftxt,
                        fontname=fontname,
                        fontsize=hf_size,
                        color=rgb,
                        fill_opacity=alpha * 0.8,
                    )

            # 2) Page number label
            label = _format_page_number(number_design, display_num, total_pages)
            cx = (xp / 100.0) * pw
            cy = (yp / 100.0) * ph
            tw = fitz.get_text_length(label, fontname=fontname, fontsize=fsize)

            if number_design == "badge_pill":
                pad_x = max(8.0, fsize * 0.7)
                pad_y = max(4.0, fsize * 0.35)
                pill = fitz.Rect(
                    cx - tw / 2.0 - pad_x,
                    cy - fsize * 0.65 - pad_y,
                    cx + tw / 2.0 + pad_x,
                    cy + fsize * 0.35 + pad_y,
                )
                shp = page.new_shape()
                shp.draw_rect(pill)
                shp.finish(color=rgb, fill=rgb, width=1.0, stroke_opacity=alpha, fill_opacity=alpha * 0.14)
                shp.commit()
            elif number_design == "badge_circle":
                radius = max(tw / 2.0 + fsize * 0.5, fsize * 0.95)
                shp = page.new_shape()
                shp.draw_circle(fitz.Point(cx, cy - fsize * 0.15), radius)
                shp.finish(color=rgb, fill=rgb, width=1.1, stroke_opacity=alpha, fill_opacity=alpha * 0.14)
                shp.commit()

            text_x = cx - tw / 2.0
            text_y = cy + fsize * 0.25
            page.insert_text(
                fitz.Point(text_x, text_y),
                label,
                fontname=fontname,
                fontsize=fsize,
                color=rgb,
                fill_opacity=alpha,
            )

        return _to_bytes(doc)
    except Exception:
        doc.close()
        raise


def add_pages(
    target: bytes,
    target_password: Optional[str],
    sources: Sequence[Tuple[bytes, Optional[str], Sequence[int]]],
    insert_index: int,
    blank_pages: int,
) -> bytes:
    """
    Insert pages into *target* and return the new PDF bytes.

    Parameters
    ----------
    target          : raw bytes of the PDF that receives the new pages
    target_password : unlock password for the target, if any
    sources         : per-source (raw_bytes, password, page_numbers) tuples;
                      page_numbers are 1-based pages taken from that source
    insert_index    : 0-based position at which insertion starts
    blank_pages     : number of blank pages (target page size) to insert
    """
    # TODO(next milestone): implement with fitz insert_pdf + new_page.
    #   doc = _open_bytes(target, target_password)
    #   insert blank pages:  doc.insert_page(pos, ...) / new_page
    #   for each source:    src = _open_bytes(raw, pwd); tgt.insert_pdf(src, from_page, to_page, start_at)
    #   return _to_bytes(doc)
    raise ValueError(
        "The Add Pages to PDF engine is almost ready — it ships in the next update."
    )
