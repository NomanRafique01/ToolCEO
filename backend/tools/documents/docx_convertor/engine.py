"""
DOCX conversion engine — ToolCEO
==================================

Supported conversions
---------------------
  docx → pdf   : LibreOffice headless  (soffice --convert-to pdf)
  docx → html  : LibreOffice headless  (soffice --convert-to html)
  docx → odt   : LibreOffice headless  (soffice --convert-to odt)
  docx → txt   : Pandoc                (pandoc -f docx -t plain)
  docx → epub  : Pandoc                (pandoc -f docx -t epub)
  docx → md    : Pandoc                (pandoc -f docx -t markdown)

Public API
----------
convert_docx(data, target_format, job_id)
    Returns the converted bytes.
    Raises RuntimeError if the required engine is unavailable.

get_docx_info(data)
    Returns { "file_size": int }
"""

from __future__ import annotations

import logging
import subprocess
import tempfile
from pathlib import Path
from typing import Optional

from platform_tools import (
    find_libreoffice,
    find_pandoc,
    install_message,
    get_subprocess_kwargs,
    libreoffice_user_installation_arg,
)

_log = logging.getLogger(__name__)

# Subprocess timeout for conversions (seconds)
_LO_TIMEOUT     = 300
_PANDOC_TIMEOUT = 120

# Targets that use LibreOffice
_LO_TARGETS = {"pdf", "html", "odt"}

# Targets that use Pandoc
_PANDOC_TARGETS = {"txt", "epub", "md"}

# LibreOffice --convert-to format strings
_LO_FORMAT_MAP = {
    "pdf":  "pdf:writer_pdf_Export",
    "html": "html",
    "odt":  "odt:writer8",
}

# Pandoc output format strings
_PANDOC_FORMAT_MAP = {
    "txt":  "plain",
    "epub": "epub",
    "md":   "markdown",
}

# Media-type per target (used by router)
MEDIA_TYPES = {
    "pdf":  "application/pdf",
    "html": "text/html; charset=utf-8",
    "odt":  "application/vnd.oasis.opendocument.text",
    "txt":  "text/plain; charset=utf-8",
    "epub": "application/epub+zip",
    "md":   "text/markdown; charset=utf-8",
}


# ---------------------------------------------------------------------------
# Progress helper
# ---------------------------------------------------------------------------

def _report(job_id: Optional[str], pct: int) -> None:
    if not job_id:
        return
    try:
        import jobs as job_store
        job_store.set_progress(job_id, pct)
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Public info helper
# ---------------------------------------------------------------------------

def get_docx_info(data: bytes) -> dict:
    """Returns basic file metadata — file_size only (no DOCX thumbnail support)."""
    return {"file_size": len(data)}


# ---------------------------------------------------------------------------
# Internal: LibreOffice conversion
# ---------------------------------------------------------------------------

def _run_libreoffice(soffice: str, input_path: Path, out_dir: Path, fmt: str) -> None:
    """
    Call LibreOffice headless to convert input_path → <fmt> in out_dir.
    Raises RuntimeError with captured stderr on failure.
    """
    lo_fmt = _LO_FORMAT_MAP[fmt]
    cmd = [
        soffice,
        libreoffice_user_installation_arg(out_dir / "_lo_profile"),
        "--headless",
        "--norestore",
        "--nofirststartwizard",
        "--convert-to", lo_fmt,
        "--outdir", str(out_dir),
        str(input_path),
    ]
    _log.debug("LibreOffice command: %s", " ".join(cmd))
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=_LO_TIMEOUT,
            **get_subprocess_kwargs(),
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(
            f"LibreOffice timed out after {_LO_TIMEOUT} s."
        ) from exc

    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(
            f"LibreOffice exited with code {proc.returncode}."
            + (f" Details: {detail}" if detail else "")
        )


def _convert_with_libreoffice(data: bytes, fmt: str, job_id: Optional[str]) -> bytes:
    """Convert DOCX bytes to *fmt* using LibreOffice; return output bytes."""
    soffice = find_libreoffice()
    if not soffice:
        raise RuntimeError(install_message("libreoffice"))

    _report(job_id, 20)

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path  = Path(tmp)
        ext = ".doc" if data.startswith(b"\xd0\xcf\x11\xe0") else ".docx"
        input_doc = tmp_path / f"input{ext}"
        input_doc.write_bytes(data)

        _report(job_id, 40)
        _run_libreoffice(soffice, input_doc, tmp_path, fmt)
        _report(job_id, 85)

        # LibreOffice names the output after the input stem
        # For odt the format string includes a filter suffix; strip it for extension
        out_ext = fmt.split(":")[0]
        output_file = tmp_path / f"input.{out_ext}"
        if not output_file.exists():
            candidates = list(tmp_path.glob(f"*.{out_ext}"))
            if not candidates:
                raise RuntimeError(
                    f"LibreOffice did not produce a .{out_ext} output file."
                )
            output_file = candidates[0]

        _report(job_id, 90)
        return output_file.read_bytes()


def _convert_with_word_com(data: bytes, job_id: Optional[str] = None) -> Optional[bytes]:
    """
    Convert Word document (.docx or legacy .doc) to PDF using native Microsoft Word
    via COM automation on Windows.

    This preserves 100% of the document's original font families, weights (regular,
    bold, italic), kerning, margins, styles, and layouts without any font substitution
    or italic-to-bold skewing.
    Returns PDF bytes, or None if Word/COM is unavailable or fails.
    """
    import sys
    if sys.platform != "win32":
        return None

    try:
        import pythoncom
        import win32com.client
    except ImportError:
        _log.debug("win32com or pythoncom is not available; skipping Word COM engine.")
        return None

    _report(job_id, 25)

    pythoncom.CoInitialize()
    try:
        ext = ".doc" if data.startswith(b"\xd0\xcf\x11\xe0") else ".docx"
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            in_file = tmp_path / f"input{ext}"
            out_file = tmp_path / "output.pdf"
            in_file.write_bytes(data)

            _report(job_id, 45)
            word = win32com.client.DispatchEx("Word.Application")
            word.Visible = False
            word.DisplayAlerts = 0
            try:
                doc = word.Documents.Open(
                    str(in_file.resolve()),
                    ReadOnly=True,
                    ConfirmConversions=False,
                    AddToRecentFiles=False,
                )
                try:
                    _report(job_id, 70)
                    # 17 = wdExportFormatPDF, 0 = wdExportOptimizeForPrint
                    doc.ExportAsFixedFormat(
                        OutputFileName=str(out_file.resolve()),
                        ExportFormat=17,
                        OpenAfterExport=False,
                        OptimizeFor=0,
                        BitmapMissingFonts=True,
                    )
                finally:
                    doc.Close(False)
            finally:
                word.Quit()

            _report(job_id, 90)
            if out_file.exists():
                return out_file.read_bytes()
    except Exception as exc:
        _log.warning("Native Word COM export failed: %s; falling back to LibreOffice", exc)
        return None
    finally:
        try:
            pythoncom.CoUninitialize()
        except Exception:
            pass

    return None


def _resolve_rpr_prop(
    run_el,
    para_el,
    style_index,
    getter,
):
    """Walk run rPr -> rStyle -> para rPr -> pStyle basedOn chain -> docDefaults."""
    from tools.documents.docx_convertor.font_resolver import _w

    # 1. Run rPr
    run_style_id = None
    if run_el is not None:
        rpr = run_el.find(_w("rPr"))
        if rpr is not None:
            val = getter(rpr)
            if val is not None:
                return val
            rs = rpr.find(_w("rStyle"))
            if rs is not None:
                run_style_id = rs.get(_w("val"))

    # 2. Run style chain
    if run_style_id:
        for st in style_index.iter_chain(run_style_id):
            if st.rpr is not None:
                val = getter(st.rpr)
                if val is not None:
                    return val

    # 3. Paragraph rPr & pStyle chain
    para_style_id = style_index.default_paragraph_style_id
    if para_el is not None:
        ppr = para_el.find(_w("pPr"))
        if ppr is not None:
            ps = ppr.find(_w("pStyle"))
            if ps is not None and ps.get(_w("val")):
                para_style_id = ps.get(_w("val"))
            p_rpr = ppr.find(_w("rPr"))
            if p_rpr is not None:
                val = getter(p_rpr)
                if val is not None:
                    return val

    if para_style_id:
        for st in style_index.iter_chain(para_style_id):
            if st.rpr is not None:
                val = getter(st.rpr)
                if val is not None:
                    return val

    # 4. docDefaults
    if style_index.doc_default_rpr is not None:
        val = getter(style_index.doc_default_rpr)
        if val is not None:
            return val

    return None


def _resolve_ppr_prop(para_el, style_index, getter):
    """Walk para pPr -> pStyle basedOn chain -> docDefaults."""
    from tools.documents.docx_convertor.font_resolver import _w

    para_style_id = style_index.default_paragraph_style_id
    if para_el is not None:
        ppr = para_el.find(_w("pPr"))
        if ppr is not None:
            ps = ppr.find(_w("pStyle"))
            if ps is not None and ps.get(_w("val")):
                para_style_id = ps.get(_w("val"))
            val = getter(ppr)
            if val is not None:
                return val

    if para_style_id:
        for st in style_index.iter_chain(para_style_id):
            if st.ppr is not None:
                val = getter(st.ppr)
                if val is not None:
                    return val

    if style_index.doc_default_ppr is not None:
        val = getter(style_index.doc_default_ppr)
        if val is not None:
            return val

    return None


def _convert_with_pymupdf(norm, job_id: Optional[str] = None) -> bytes:
    """
    Pure-Python PDF fallback using PyMuPDF ``Story`` with ``@font-face`` rules
    pointing directly to the resolved (embedded, bundled, or substituted) font files.
    Preserves exact font families, sizes, colors, bold/italic weights, and spacing.
    """
    import html as html_lib
    import io
    import shutil
    import zipfile
    from lxml import etree
    import pymupdf
    from tools.documents.docx_convertor.font_resolver import _w

    _report(job_id, 40)

    def _bool_prop(tag: str):
        def _get(rpr):
            el = rpr.find(_w(tag))
            if el is None:
                return None
            val = el.get(_w("val"))
            if val is None:
                return True
            return val.lower() not in {"0", "false", "off"}
        return _get

    def _sz_prop(rpr):
        el = rpr.find(_w("sz"))
        if el is not None and el.get(_w("val")):
            try:
                return float(el.get(_w("val"))) / 2.0
            except ValueError:
                pass
        return None

    def _color_prop(rpr):
        el = rpr.find(_w("color"))
        if el is not None:
            val = (el.get(_w("val")) or "").strip()
            if val and val.lower() != "auto" and len(val) == 6:
                return f"#{val}"
        return None

    def _spacing_prop(ppr):
        el = ppr.find(_w("spacing"))
        if el is None:
            return None
        before = el.get(_w("before"))
        after = el.get(_w("after"))
        if before is None and after is None:
            return None
        return (
            float(before) / 20.0 if before is not None else None,
            float(after) / 20.0 if after is not None else None,
        )

    def _jc_prop(ppr):
        el = ppr.find(_w("jc"))
        if el is not None:
            val = (el.get(_w("val")) or "").lower()
            if val in {"left", "center", "right", "both"}:
                return "justify" if val == "both" else val
        return None

    with zipfile.ZipFile(io.BytesIO(norm.docx_bytes), "r") as zf:
        doc_root = etree.fromstring(zf.read("word/document.xml"))

    body = doc_root.find(_w("body"))
    used_families = set()
    para_html_blocks: list[str] = []

    def _render_para(para_el) -> str:
        spacing = _resolve_ppr_prop(para_el, norm.style_index, _spacing_prop)
        before_pt = spacing[0] if spacing and spacing[0] is not None else 0.0
        after_pt = spacing[1] if spacing and spacing[1] is not None else 6.0
        align = _resolve_ppr_prop(para_el, norm.style_index, _jc_prop) or "left"

        spans_html: list[str] = []
        for run in para_el.findall(_w("r")):
            rpr = run.find(_w("rPr"))
            rfonts = rpr.find(_w("rFonts")) if rpr is not None else None
            fam = None
            if rfonts is not None:
                fam = rfonts.get(_w("ascii")) or rfonts.get(_w("hAnsi"))
            if not fam:
                fam = norm.sub_config.get("global_default", "Calibri")
            used_families.add(fam)

            sz = _resolve_rpr_prop(run, para_el, norm.style_index, _sz_prop) or 11.0
            color = _resolve_rpr_prop(run, para_el, norm.style_index, _color_prop) or "#000000"
            is_bold = bool(_resolve_rpr_prop(run, para_el, norm.style_index, _bool_prop("b")))
            is_italic = bool(_resolve_rpr_prop(run, para_el, norm.style_index, _bool_prop("i")))

            parts: list[str] = []
            for child in run:
                if child.tag == _w("t"):
                    parts.append(html_lib.escape(child.text or ""))
                elif child.tag == _w("br"):
                    parts.append("<br/>")
                elif child.tag == _w("tab"):
                    parts.append("&nbsp;&nbsp;&nbsp;&nbsp;")

            if not parts:
                continue

            style_css = (
                f"font-family: '{fam}'; "
                f"font-size: {sz:.2f}pt; "
                f"color: {color}; "
                f"font-weight: {'bold' if is_bold else 'normal'}; "
                f"font-style: {'italic' if is_italic else 'normal'};"
            )
            spans_html.append(f'<span style="{style_css}">{"".join(parts)}</span>')

        content = "".join(spans_html) or "&nbsp;"
        p_css = (
            f"margin-top: {before_pt:.2f}pt; "
            f"margin-bottom: {after_pt:.2f}pt; "
            f"text-align: {align};"
        )
        return f'<p style="{p_css}">{content}</p>'

    if body is not None:
        for child in body:
            if child.tag == _w("p"):
                para_html_blocks.append(_render_para(child))
            elif child.tag == _w("tbl"):
                rows_html = []
                for tr in child.findall(_w("tr")):
                    cells_html = []
                    for tc in tr.findall(_w("tc")):
                        cell_ps = "".join(_render_para(p) for p in tc.findall(_w("p")))
                        cells_html.append(
                            f'<td style="border: 0.5pt solid #ccc; padding: 4pt;">{cell_ps}</td>'
                        )
                    rows_html.append(f"<tr>{''.join(cells_html)}</tr>")
                para_html_blocks.append(
                    f'<table style="border-collapse: collapse; width: 100%;">{"".join(rows_html)}</table>'
                )

    _report(job_id, 65)

    with tempfile.TemporaryDirectory() as font_tmp:
        font_dir = Path(font_tmp)
        font_face_rules: list[str] = []
        copied_idx = 0
        for fam in sorted(used_families):
            variants = norm.registry.get_all_variants(fam)
            for (is_b, is_i), src_path in variants.items():
                if not src_path.exists():
                    continue
                local_name = f"f_{copied_idx}{src_path.suffix.lower()}"
                copied_idx += 1
                shutil.copy2(src_path, font_dir / local_name)
                font_face_rules.append(
                    f"@font-face {{\n"
                    f"  font-family: '{fam}';\n"
                    f"  src: url('{local_name}');\n"
                    f"  font-weight: {'bold' if is_b else 'normal'};\n"
                    f"  font-style: {'italic' if is_i else 'normal'};\n"
                    f"}}"
                )

        full_html = (
            "<!DOCTYPE html><html><head><meta charset='utf-8'><style>\n"
            + "\n".join(font_face_rules)
            + "\nbody { margin: 0; padding: 0; }\n</style></head><body>\n"
            + "\n".join(para_html_blocks)
            + "\n</body></html>"
        )

        arch = pymupdf.Archive(str(font_dir))
        story = pymupdf.Story(html=full_html, archive=arch)
        pdf_buf = io.BytesIO()
        writer = pymupdf.DocumentWriter(pdf_buf)
        mediabox = pymupdf.paper_rect("letter")
        where = mediabox + (72, 72, -72, -72)
        more = True
        while more:
            dev = writer.begin_page(mediabox)
            more, _ = story.place(where)
            story.draw(dev)
            writer.end_page()
        writer.close()

    _report(job_id, 90)
    return pdf_buf.getvalue()


def _convert_to_pdf(data: bytes, job_id: Optional[str] = None) -> bytes:
    """
    Convert Word (.docx / .doc) to PDF.
    1. For OOXML (.docx), resolves theme fonts (word/theme/theme1.xml), full
       style inheritance chains, embedded fonts, and deliberate font substitution.
    2. Tries native Microsoft Word via COM on Windows if available.
    3. Falls back to LibreOffice headless if installed.
    4. Falls back to PyMuPDF Story with exact resolved font files if neither is installed.
    """
    is_legacy_doc = data.startswith(b"\xd0\xcf\x11\xe0")
    if is_legacy_doc:
        res = _convert_with_word_com(data, job_id)
        if res is not None:
            return res
        return _convert_with_libreoffice(data, "pdf", job_id)

    from tools.documents.docx_convertor.font_resolver import normalize_docx_fonts

    with tempfile.TemporaryDirectory() as emb_tmp:
        norm = normalize_docx_fonts(data, embedded_dir=Path(emb_tmp))
        res = _convert_with_word_com(norm.docx_bytes, job_id)
        if res is not None:
            return res

        if find_libreoffice():
            return _convert_with_libreoffice(norm.docx_bytes, "pdf", job_id)

        _log.info("Word COM and LibreOffice unavailable; rendering PDF via PyMuPDF fallback.")
        return _convert_with_pymupdf(norm, job_id)


# ---------------------------------------------------------------------------
# Internal: Pandoc conversion
# ---------------------------------------------------------------------------

def _run_pandoc(pandoc: str, input_path: Path, output_path: Path, fmt: str) -> None:
    """
    Call Pandoc to convert input_path (DOCX) → output_path.
    Raises RuntimeError on failure.
    """
    pandoc_fmt = _PANDOC_FORMAT_MAP[fmt]
    cmd = [
        pandoc,
        str(input_path),
        "-f", "docx",
        "-t", pandoc_fmt,
        "-o", str(output_path),
        "--standalone",
    ]
    _log.debug("Pandoc command: %s", " ".join(cmd))
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=_PANDOC_TIMEOUT,
            **get_subprocess_kwargs(),
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"Pandoc timed out after {_PANDOC_TIMEOUT} s.") from exc

    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(
            f"Pandoc exited with code {proc.returncode}."
            + (f" Details: {detail}" if detail else "")
        )


def _convert_with_pandoc(data: bytes, fmt: str, job_id: Optional[str]) -> bytes:
    """Convert DOCX bytes to *fmt* using Pandoc; return output bytes."""
    pandoc = find_pandoc()
    if not pandoc:
        raise RuntimeError(install_message("pandoc"))

    _report(job_id, 20)

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path    = Path(tmp)
        input_doc   = tmp_path / "input.docx"
        output_file = tmp_path / f"output.{fmt}"
        input_doc.write_bytes(data)

        _report(job_id, 40)
        _run_pandoc(pandoc, input_doc, output_file, fmt)
        _report(job_id, 90)

        if not output_file.exists():
            raise RuntimeError(f"Pandoc did not produce a .{fmt} output file.")

        return output_file.read_bytes()


# ---------------------------------------------------------------------------
# Main public conversion entry point
# ---------------------------------------------------------------------------

def convert_docx(
    data: bytes,
    target_format: str,
    job_id: Optional[str] = None,
) -> bytes:
    """
    Convert DOCX bytes to *target_format*.

    Parameters
    ----------
    data          : raw bytes of the .docx file
    target_format : one of "pdf", "html", "odt", "txt", "epub", "md"
    job_id        : optional SSE job id for progress reporting

    Returns
    -------
    bytes — the converted file content

    Raises
    ------
    ValueError   — unsupported target format
    RuntimeError — engine unavailable or conversion failure
    """
    fmt = target_format.lower().lstrip(".")

    if fmt not in (_LO_TARGETS | _PANDOC_TARGETS):
        raise ValueError(
            f"Unsupported target format '{fmt}'. "
            f"Supported: {', '.join(sorted(_LO_TARGETS | _PANDOC_TARGETS))}"
        )

    _report(job_id, 10)

    if fmt == "pdf":
        return _convert_to_pdf(data, job_id)
    elif fmt in _LO_TARGETS:
        return _convert_with_libreoffice(data, fmt, job_id)
    else:
        return _convert_with_pandoc(data, fmt, job_id)
