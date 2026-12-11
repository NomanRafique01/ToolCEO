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
