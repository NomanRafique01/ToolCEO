"""
DOCX Theme, Style Inheritance, and Font Availability Resolver
=============================================================

Resolves WordprocessingML (OOXML) theme font references (e.g. ``majorHAnsi``,
``minorHAnsi``, ``majorEastAsia``, ``minorBidi``) from ``word/theme/theme1.xml``
(or the relationship-referenced theme part), walks full ``w:basedOn`` and
``docDefaults`` style inheritance chains, extracts embedded fonts from
``word/fontTable.xml``, checks font availability on the rendering system (plus
bundled ``fonts/``), and applies a deliberate, configurable substitution map
when an exact font is unavailable.
"""

from __future__ import annotations

import io
import json
import logging
import os
import posixpath
import sys
import tempfile
import uuid
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

from lxml import etree

_log = logging.getLogger(__name__)

# OOXML XML namespaces
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"

_THEME_REL_TYPE = (
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme"
)

_MODULE_DIR = Path(__file__).resolve().parent
_DEFAULT_SUB_CONFIG_PATH = _MODULE_DIR / "font_substitution.json"
_BUNDLED_FONTS_DIR = _MODULE_DIR / "fonts"


def _w(tag: str) -> str:
    return f"{{{W_NS}}}{tag}"


def _a(tag: str) -> str:
    return f"{{{A_NS}}}{tag}"


def _r(tag: str) -> str:
    return f"{{{R_NS}}}{tag}"


# ---------------------------------------------------------------------------
# Theme font parsing
# ---------------------------------------------------------------------------

@dataclass
class ThemeFontMap:
    """Resolved font family names from ``word/theme/theme*.xml``."""

    major_latin: Optional[str] = None
    major_ea: Optional[str] = None
    major_cs: Optional[str] = None
    minor_latin: Optional[str] = None
    minor_ea: Optional[str] = None
    minor_cs: Optional[str] = None
    theme_path: str = "word/theme/theme1.xml"

    def resolve_theme_ref(self, theme_attr: Optional[str]) -> Optional[str]:
        """Resolve an OOXML ``ST_Theme`` value to a typeface name."""
        if not theme_attr:
            return None
        mapping = {
            "majorHAnsi": self.major_latin,
            "majorAscii": self.major_latin,
            "majorEastAsia": self.major_ea or self.major_latin,
            "majorBidi": self.major_cs or self.major_latin,
            "minorHAnsi": self.minor_latin,
            "minorAscii": self.minor_latin,
            "minorEastAsia": self.minor_ea or self.minor_latin,
            "minorBidi": self.minor_cs or self.minor_latin,
        }
        val = mapping.get(theme_attr)
        return val if val else None


def _find_theme_path(zf: zipfile.ZipFile) -> str:
    """Locate the theme XML path via ``word/_rels/document.xml.rels``."""
    rels_path = "word/_rels/document.xml.rels"
    if rels_path in zf.namelist():
        try:
            root = etree.fromstring(zf.read(rels_path))
            for rel in root:
                if rel.get("Type") == _THEME_REL_TYPE:
                    target = (rel.get("Target") or "").lstrip("/")
                    if target:
                        if not target.startswith("word/"):
                            target = posixpath.normpath(posixpath.join("word", target))
                        if target in zf.namelist():
                            return target
        except Exception as exc:
            _log.debug("Failed to parse %s: %s", rels_path, exc)
    return "word/theme/theme1.xml"


def _extract_font_group(group_el: Optional[etree._Element]) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """Extract (latin, ea, cs) typefaces from ``<a:majorFont>`` or ``<a:minorFont>``."""
    if group_el is None:
        return None, None, None

    def _typeface(tag_name: str) -> Optional[str]:
        el = group_el.find(_a(tag_name))
        if el is not None:
            tf = (el.get("typeface") or "").strip()
            if tf:
                return tf
        return None

    latin = _typeface("latin")
    ea = _typeface("ea")
    cs = _typeface("cs")

    # Fallback to <a:font script="..." typeface="..."/> when ea/cs is empty
    if not ea or not cs:
        for font_el in group_el.findall(_a("font")):
            script = (font_el.get("script") or "").strip()
            tf = (font_el.get("typeface") or "").strip()
            if not tf:
                continue
            if not ea and script in {"Hans", "Hant", "Jpan", "Hang"}:
                ea = tf
            elif not cs and script in {"Arab", "Hebr", "Syrc", "Thaa"}:
                cs = tf

    return latin, ea, cs


def load_theme_fonts(zf: zipfile.ZipFile) -> ThemeFontMap:
    """Load and parse the referenced theme XML (default ``word/theme/theme1.xml``)."""
    theme_path = _find_theme_path(zf)
    result = ThemeFontMap(theme_path=theme_path)
    if theme_path not in zf.namelist():
        _log.debug("Theme file %s not found in DOCX.", theme_path)
        return result

    try:
        root = etree.fromstring(zf.read(theme_path))
    except Exception as exc:
        _log.warning("Failed to parse theme XML %s: %s", theme_path, exc)
        return result

    font_scheme = root.find(f".//{_a('themeElements')}/{_a('fontScheme')}")
    if font_scheme is None:
        font_scheme = root.find(f".//{_a('fontScheme')}")
    if font_scheme is None:
        return result

    maj_lat, maj_ea, maj_cs = _extract_font_group(font_scheme.find(_a("majorFont")))
    min_lat, min_ea, min_cs = _extract_font_group(font_scheme.find(_a("minorFont")))

    result.major_latin = maj_lat
    result.major_ea = maj_ea
    result.major_cs = maj_cs
    result.minor_latin = min_lat
    result.minor_ea = min_ea
    result.minor_cs = min_cs
    return result


# ---------------------------------------------------------------------------
# Style index & inheritance chain
# ---------------------------------------------------------------------------

@dataclass
class StyleDef:
    style_id: str
    style_type: str
    name: str
    based_on: Optional[str]
    rpr: Optional[etree._Element]
    ppr: Optional[etree._Element]


@dataclass
class StyleIndex:
    styles: Dict[str, StyleDef] = field(default_factory=dict)
    doc_default_rpr: Optional[etree._Element] = None
    doc_default_ppr: Optional[etree._Element] = None
    default_paragraph_style_id: Optional[str] = None

    def iter_chain(self, style_id: Optional[str]) -> Iterable[StyleDef]:
        """Yield ``StyleDef`` objects walking ``w:basedOn`` with cycle protection."""
        visited = set()
        curr = style_id
        while curr and curr not in visited:
            visited.add(curr)
            st = self.styles.get(curr)
            if st is None:
                break
            yield st
            curr = st.based_on


def load_styles(zf: zipfile.ZipFile) -> StyleIndex:
    """Parse ``word/styles.xml`` into a ``StyleIndex``."""
    index = StyleIndex()
    if "word/styles.xml" not in zf.namelist():
        return index

    try:
        root = etree.fromstring(zf.read("word/styles.xml"))
    except Exception as exc:
        _log.warning("Failed to parse word/styles.xml: %s", exc)
        return index

    doc_defaults = root.find(_w("docDefaults"))
    if doc_defaults is not None:
        rpr_def = doc_defaults.find(_w("rPrDefault"))
        if rpr_def is not None:
            index.doc_default_rpr = rpr_def.find(_w("rPr"))
        ppr_def = doc_defaults.find(_w("pPrDefault"))
        if ppr_def is not None:
            index.doc_default_ppr = ppr_def.find(_w("pPr"))

    for st_el in root.findall(_w("style")):
        sid = st_el.get(_w("styleId"))
        if not sid:
            continue
        stype = st_el.get(_w("type"), "paragraph")
        name_el = st_el.find(_w("name"))
        sname = name_el.get(_w("val"), sid) if name_el is not None else sid
        based_el = st_el.find(_w("basedOn"))
        based_on = based_el.get(_w("val")) if based_el is not None else None
        rpr = st_el.find(_w("rPr"))
        ppr = st_el.find(_w("pPr"))
        index.styles[sid] = StyleDef(
            style_id=sid,
            style_type=stype,
            name=sname,
            based_on=based_on,
            rpr=rpr,
            ppr=ppr,
        )
        if stype == "paragraph" and st_el.get(_w("default")) in {"1", "true", "on"}:
            index.default_paragraph_style_id = sid

    return index


# ---------------------------------------------------------------------------
# Font resolution priority:
#   a. Literal w:rFonts (w:ascii / w:hAnsi / w:eastAsia / w:cs)
#   b. Theme w:rFonts (w:asciiTheme / w:hAnsiTheme / w:eastAsiaTheme / w:cstheme)
#   c. Inherited rPr chain (run style -> para rPr -> para style -> basedOn -> docDefaults)
#   d. Global default (with logged warning)
# ---------------------------------------------------------------------------

@dataclass
class ResolvedFonts:
    ascii: Optional[str] = None
    hAnsi: Optional[str] = None
    eastAsia: Optional[str] = None
    cs: Optional[str] = None

    @property
    def primary_latin(self) -> Optional[str]:
        return self.ascii or self.hAnsi

    def is_latin_complete(self) -> bool:
        return bool(self.ascii and self.hAnsi)

    def is_complete(self) -> bool:
        return bool(self.ascii and self.hAnsi and self.eastAsia and self.cs)


def resolve_rfonts_element(
    rfonts_el: Optional[etree._Element],
    theme_fonts: ThemeFontMap,
) -> ResolvedFonts:
    """
    Resolve fonts from a single ``<w:rFonts>`` element:
      (a) literal attributes first, then
      (b) theme attributes via ``theme_fonts``.
    """
    res = ResolvedFonts()
    if rfonts_el is None:
        return res

    # (a) Literal font names take highest priority
    lit_ascii = (rfonts_el.get(_w("ascii")) or "").strip() or None
    lit_hansi = (rfonts_el.get(_w("hAnsi")) or "").strip() or None
    lit_ea = (rfonts_el.get(_w("eastAsia")) or "").strip() or None
    lit_cs = (rfonts_el.get(_w("cs")) or "").strip() or None

    # (b) Theme font references if literal is absent
    res.ascii = lit_ascii or theme_fonts.resolve_theme_ref(rfonts_el.get(_w("asciiTheme")))
    res.hAnsi = lit_hansi or theme_fonts.resolve_theme_ref(rfonts_el.get(_w("hAnsiTheme")))
    res.eastAsia = lit_ea or theme_fonts.resolve_theme_ref(rfonts_el.get(_w("eastAsiaTheme")))
    res.cs = lit_cs or theme_fonts.resolve_theme_ref(rfonts_el.get(_w("cstheme")))

    # Mirror ascii <-> hAnsi if only one was specified on this element
    if res.ascii and not res.hAnsi:
        res.hAnsi = res.ascii
    elif res.hAnsi and not res.ascii:
        res.ascii = res.hAnsi

    return res


def _merge_resolved(target: ResolvedFonts, source: ResolvedFonts) -> None:
    if not target.ascii and source.ascii:
        target.ascii = source.ascii
    if not target.hAnsi and source.hAnsi:
        target.hAnsi = source.hAnsi
    if not target.eastAsia and source.eastAsia:
        target.eastAsia = source.eastAsia
    if not target.cs and source.cs:
        target.cs = source.cs


def resolve_style_fonts(
    style_id: Optional[str],
    style_index: StyleIndex,
    theme_fonts: ThemeFontMap,
    *,
    global_default: Optional[str] = None,
    warn_on_default: bool = False,
) -> ResolvedFonts:
    """
    Resolve fonts for a style by walking its ``w:basedOn`` chain and then
    ``docDefaults``.  Crucially, the style's own ``w:rFonts`` (including theme
    refs like ``majorHAnsi``) is resolved BEFORE walking ``basedOn`` (e.g.
    ``Normal`` with ``minorHAnsi``), so headings never inherit Normal's font.
    """
    res = ResolvedFonts()
    for st in style_index.iter_chain(style_id):
        if st.rpr is not None:
            rfonts = st.rpr.find(_w("rFonts"))
            if rfonts is not None:
                _merge_resolved(res, resolve_rfonts_element(rfonts, theme_fonts))
                if res.is_complete():
                    return res

    if style_index.doc_default_rpr is not None:
        rfonts = style_index.doc_default_rpr.find(_w("rFonts"))
        if rfonts is not None:
            _merge_resolved(res, resolve_rfonts_element(rfonts, theme_fonts))

    if not res.primary_latin and global_default:
        if warn_on_default:
            _log.warning(
                "Could not resolve Latin font for style %r from literal, theme, "
                "or inheritance chain; falling back to global default %r.",
                style_id,
                global_default,
            )
        res.ascii = res.ascii or global_default
        res.hAnsi = res.hAnsi or global_default

    if not res.eastAsia and res.primary_latin:
        res.eastAsia = res.primary_latin
    if not res.cs and res.primary_latin:
        res.cs = res.primary_latin
    return res


def resolve_run_fonts(
    run_el: Optional[etree._Element],
    para_el: Optional[etree._Element],
    style_index: StyleIndex,
    theme_fonts: ThemeFontMap,
    *,
    global_default: str = "Calibri",
    para_label: Optional[str] = None,
) -> ResolvedFonts:
    """
    Resolve fonts for a ``<w:r>`` run following the strict priority order:
      a. Run's literal ``w:rFonts``
      b. Run's theme ``w:rFonts``
      c. Run style chain -> Paragraph ``w:pPr/w:rPr`` -> Paragraph style
         ``w:basedOn`` chain -> ``docDefaults``
      d. Global default (logs a warning naming paragraph/style)
    """
    res = ResolvedFonts()

    # 1. Run's own rPr/rFonts
    run_style_id: Optional[str] = None
    if run_el is not None:
        rpr = run_el.find(_w("rPr"))
        if rpr is not None:
            rfonts = rpr.find(_w("rFonts"))
            if rfonts is not None:
                _merge_resolved(res, resolve_rfonts_element(rfonts, theme_fonts))
            rstyle = rpr.find(_w("rStyle"))
            if rstyle is not None:
                run_style_id = rstyle.get(_w("val"))

    # 2. Run character style chain
    if run_style_id and not res.is_complete():
        for st in style_index.iter_chain(run_style_id):
            if st.rpr is not None:
                _merge_resolved(res, resolve_rfonts_element(st.rpr.find(_w("rFonts")), theme_fonts))
                if res.is_complete():
                    break

    # 3. Paragraph's own rPr and pStyle chain
    para_style_id: Optional[str] = style_index.default_paragraph_style_id
    if para_el is not None and not res.is_complete():
        ppr = para_el.find(_w("pPr"))
        if ppr is not None:
            pstyle = ppr.find(_w("pStyle"))
            if pstyle is not None and pstyle.get(_w("val")):
                para_style_id = pstyle.get(_w("val"))
            p_rpr = ppr.find(_w("rPr"))
            if p_rpr is not None:
                _merge_resolved(res, resolve_rfonts_element(p_rpr.find(_w("rFonts")), theme_fonts))

    if para_style_id and not res.is_complete():
        for st in style_index.iter_chain(para_style_id):
            if st.rpr is not None:
                _merge_resolved(res, resolve_rfonts_element(st.rpr.find(_w("rFonts")), theme_fonts))
                if res.is_complete():
                    break

    # 4. docDefaults
    if style_index.doc_default_rpr is not None and not res.is_complete():
        _merge_resolved(
            res,
            resolve_rfonts_element(style_index.doc_default_rpr.find(_w("rFonts")), theme_fonts),
        )

    # 5. Global default fallback (logged)
    if not res.primary_latin:
        _log.warning(
            "Unresolved font for paragraph %s (style=%r, run_style=%r); "
            "falling back to global default %r.",
            para_label or "<unknown>",
            para_style_id,
            run_style_id,
            global_default,
        )
        res.ascii = global_default
        res.hAnsi = global_default

    if not res.eastAsia:
        res.eastAsia = res.primary_latin
    if not res.cs:
        res.cs = res.primary_latin

    return res


# ---------------------------------------------------------------------------
# Font substitution config
# ---------------------------------------------------------------------------

def load_substitution_config(config_path: Optional[Path] = None) -> dict:
    """
    Load ``font_substitution.json`` (or path in ``TOOLCEO_FONT_SUBSTITUTION_CONFIG``).
    """
    env_path = os.environ.get("TOOLCEO_FONT_SUBSTITUTION_CONFIG")
    path = config_path or (Path(env_path) if env_path else _DEFAULT_SUB_CONFIG_PATH)
    default_cfg = {
        "substitutions": {
            "Aptos Display": ["Calibri", "Carlito", "Liberation Sans", "DejaVu Sans"],
            "Aptos": ["Calibri", "Carlito", "Liberation Sans", "DejaVu Sans"],
        },
        "global_default": "Calibri",
        "global_default_fallbacks": ["Carlito", "Liberation Sans", "DejaVu Sans", "Arial"],
    }
    if not path.exists():
        return default_cfg
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return default_cfg
        return {
            "substitutions": data.get("substitutions", default_cfg["substitutions"]),
            "global_default": data.get("global_default", default_cfg["global_default"]),
            "global_default_fallbacks": data.get(
                "global_default_fallbacks", default_cfg["global_default_fallbacks"]
            ),
        }
    except Exception as exc:
        _log.warning("Failed to read font substitution config %s: %s", path, exc)
        return default_cfg


# ---------------------------------------------------------------------------
# Embedded font extraction (word/fontTable.xml + .odttf de-obfuscation)
# ---------------------------------------------------------------------------

def _deobfuscate_odttf(raw: bytes, font_key: str) -> bytes:
    """
    De-obfuscate an OOXML ``.odttf`` font stream using ``w:fontKey`` GUID.
    Per ECMA-376 §17.8.1, the first 32 bytes are XORed with the 16-byte GUID
    (in reversed byte order) repeated twice.
    """
    cleaned = font_key.strip().strip("{}")
    guid = uuid.UUID(cleaned)
    # Standard Microsoft GUID byte order in .odttf is bytes_le reversed
    key_bytes = guid.bytes_le[::-1]
    buf = bytearray(raw)
    limit = min(32, len(buf))
    for i in range(limit):
        buf[i] ^= key_bytes[i % 16]
    return bytes(buf)


def extract_embedded_fonts(zf: zipfile.ZipFile, out_dir: Path) -> Dict[str, Dict[Tuple[bool, bool], Path]]:
    """
    Extract embedded fonts referenced in ``word/fontTable.xml`` and
    ``word/_rels/fontTable.xml.rels`` into *out_dir*.

    Returns mapping ``{family_lower: {(bold, italic): Path}}``.
    """
    extracted: Dict[str, Dict[Tuple[bool, bool], Path]] = {}
    if "word/fontTable.xml" not in zf.namelist():
        return extracted
    rels_path = "word/_rels/fontTable.xml.rels"
    rels: Dict[str, str] = {}
    if rels_path in zf.namelist():
        try:
            rels_root = etree.fromstring(zf.read(rels_path))
            for rel in rels_root:
                rid = rel.get("Id")
                tgt = (rel.get("Target") or "").lstrip("/")
                if rid and tgt:
                    if not tgt.startswith("word/"):
                        tgt = posixpath.normpath(posixpath.join("word", tgt))
                    rels[rid] = tgt
        except Exception as exc:
            _log.debug("Failed to parse %s: %s", rels_path, exc)

    if not rels:
        return extracted

    try:
        ft_root = etree.fromstring(zf.read("word/fontTable.xml"))
    except Exception as exc:
        _log.debug("Failed to parse word/fontTable.xml: %s", exc)
        return extracted

    variant_tags = (
        ("embedRegular", False, False),
        ("embedBold", True, False),
        ("embedItalic", False, True),
        ("embedBoldItalic", True, True),
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    for font_el in ft_root.findall(_w("font")):
        family = (font_el.get(_w("name")) or "").strip()
        if not family:
            continue
        for tag_name, is_bold, is_italic in variant_tags:
            emb = font_el.find(_w(tag_name))
            if emb is None:
                continue
            rid = emb.get(_r("id"))
            font_key = emb.get(_w("fontKey"))
            target = rels.get(rid or "")
            if not target or target not in zf.namelist():
                continue
            raw = zf.read(target)
            if target.lower().endswith(".odttf") and font_key:
                try:
                    raw = _deobfuscate_odttf(raw, font_key)
                except Exception as exc:
                    _log.warning("Failed to de-obfuscate %s for %s: %s", target, family, exc)
                    continue
            safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in family)
            suffix = f"{'_b' if is_bold else ''}{'_i' if is_italic else ''}.ttf"
            dest = out_dir / f"{safe_name}{suffix}"
            dest.write_bytes(raw)
            extracted.setdefault(family.lower(), {})[(is_bold, is_italic)] = dest

    return extracted


# ---------------------------------------------------------------------------
# System + bundled font registry
# ---------------------------------------------------------------------------

def _system_font_dirs() -> List[Path]:
    dirs: List[Path] = []
    if sys.platform == "win32":
        windir = Path(os.environ.get("WINDIR", r"C:\Windows"))
        dirs.append(windir / "Fonts")
        local_app = os.environ.get("LOCALAPPDATA")
        if local_app:
            dirs.append(Path(local_app) / "Microsoft" / "Windows" / "Fonts")
    elif sys.platform == "darwin":
        dirs.extend([
            Path("/System/Library/Fonts"),
            Path("/Library/Fonts"),
            Path.home() / "Library" / "Fonts",
        ])
    else:
        dirs.extend([
            Path("/usr/share/fonts"),
            Path("/usr/local/share/fonts"),
            Path.home() / ".local" / "share" / "fonts",
            Path.home() / ".fonts",
        ])
    return [d for d in dirs if d.exists()]


def _inspect_ttf_metadata(font_path: Path) -> List[Tuple[str, bool, bool]]:
    """
    Return list of ``(family_name, is_bold, is_italic)`` from a TTF/OTF/TTC file.
    """
    try:
        from fontTools.ttLib import TTCollection, TTFont
    except ImportError:
        return []

    results: List[Tuple[str, bool, bool]] = []
    try:
        if font_path.suffix.lower() == ".ttc":
            fonts = TTCollection(str(font_path)).fonts
        else:
            fonts = [TTFont(str(font_path), lazy=True)]
    except Exception:
        return []

    for tt in fonts:
        try:
            name_tbl = tt["name"] if "name" in tt else None
            os2_tbl = tt["OS/2"] if "OS/2" in tt else None
            is_bold = False
            is_italic = False
            if os2_tbl is not None:
                fs = getattr(os2_tbl, "fsSelection", 0)
                is_bold = bool(fs & 0x20) or getattr(os2_tbl, "usWeightClass", 400) >= 600
                is_italic = bool(fs & 0x01)

            families = set()
            subfamilies = set()
            if name_tbl is not None:
                for rec in name_tbl.names:
                    if rec.nameID in (1, 16):
                        try:
                            val = rec.toUnicode().strip()
                            if val:
                                families.add(val)
                        except Exception:
                            pass
                    elif rec.nameID in (2, 17):
                        try:
                            val = rec.toUnicode().strip().lower()
                            if val:
                                subfamilies.add(val)
                        except Exception:
                            pass

            for sf in subfamilies:
                if "bold" in sf:
                    is_bold = True
                if "italic" in sf or "oblique" in sf:
                    is_italic = True

            for fam in families:
                results.append((fam, is_bold, is_italic))
        except Exception:
            pass
        finally:
            try:
                tt.close()
            except Exception:
                pass

    return results


class FontRegistry:
    """Indexes available font families -> ``{(bold, italic): Path}``."""

    def __init__(
        self,
        bundled_dir: Optional[Path] = None,
        extra_dirs: Optional[List[Path]] = None,
    ) -> None:
        self._families: Dict[str, Dict[Tuple[bool, bool], Path]] = {}
        self._canonical_names: Dict[str, str] = {}
        self._scan_dirs(bundled_dir or _BUNDLED_FONTS_DIR, extra_dirs)

    def _scan_dirs(self, bundled_dir: Path, extra_dirs: Optional[List[Path]]) -> None:
        search_dirs: List[Path] = []
        if bundled_dir.exists():
            search_dirs.append(bundled_dir)
        if extra_dirs:
            search_dirs.extend([d for d in extra_dirs if d.exists()])
        search_dirs.extend(_system_font_dirs())

        exts = {".ttf", ".otf", ".ttc"}
        for base_dir in search_dirs:
            for root_dir, _, files in os.walk(base_dir):
                for fname in files:
                    fpath = Path(root_dir) / fname
                    if fpath.suffix.lower() not in exts:
                        continue
                    for fam, is_bold, is_italic in _inspect_ttf_metadata(fpath):
                        key = fam.lower()
                        self._canonical_names.setdefault(key, fam)
                        variants = self._families.setdefault(key, {})
                        # First match wins (bundled/extra take priority over system)
                        variants.setdefault((is_bold, is_italic), fpath)

    def with_embedded(
        self, embedded: Dict[str, Dict[Tuple[bool, bool], Path]]
    ) -> "FontRegistry":
        """Return a shallow-copied registry prioritizing *embedded* fonts."""
        clone = FontRegistry.__new__(FontRegistry)
        clone._families = {k: dict(v) for k, v in self._families.items()}
        clone._canonical_names = dict(self._canonical_names)
        for fam_lower, variants in embedded.items():
            merged = clone._families.setdefault(fam_lower, {})
            for style_key, fpath in variants.items():
                merged[style_key] = fpath
            clone._canonical_names.setdefault(fam_lower, fam_lower)
        return clone

    def has_family(self, family: str) -> bool:
        return family.strip().lower() in self._families

    def canonical_name(self, family: str) -> str:
        return self._canonical_names.get(family.strip().lower(), family)

    def get_font_file(
        self, family: str, bold: bool = False, italic: bool = False
    ) -> Optional[Path]:
        variants = self._families.get(family.strip().lower())
        if not variants:
            return None
        for candidate in (
            (bold, italic),
            (bold, False),
            (False, italic),
            (False, False),
        ):
            if candidate in variants:
                return variants[candidate]
        return next(iter(variants.values()), None)

    def get_all_variants(self, family: str) -> Dict[Tuple[bool, bool], Path]:
        return dict(self._families.get(family.strip().lower(), {}))


_CACHED_SYSTEM_REGISTRY: Optional[FontRegistry] = None


def get_system_font_registry() -> FontRegistry:
    global _CACHED_SYSTEM_REGISTRY
    if _CACHED_SYSTEM_REGISTRY is None:
        _CACHED_SYSTEM_REGISTRY = FontRegistry()
    return _CACHED_SYSTEM_REGISTRY


def resolve_available_font(
    family: str,
    registry: FontRegistry,
    sub_config: dict,
) -> Tuple[str, bool]:
    """
    Check if *family* is available in *registry*.
    If not, look up a deliberate substitute in *sub_config*.

    Returns ``(effective_family_name, was_substituted)``.
    """
    if registry.has_family(family):
        return registry.canonical_name(family), False

    subs: Dict[str, List[str]] = sub_config.get("substitutions", {})
    candidates: List[str] = []
    for k, v in subs.items():
        if k.lower() == family.lower():
            candidates = list(v)
            break

    for cand in candidates:
        if registry.has_family(cand):
            canon = registry.canonical_name(cand)
            _log.info(
                "Font %r is not installed or embedded; using configured substitute %r.",
                family,
                canon,
            )
            return canon, True

    # Global fallback candidates
    fallbacks = [sub_config.get("global_default", "Calibri")] + list(
        sub_config.get("global_default_fallbacks", [])
    )
    for fb in fallbacks:
        if fb and registry.has_family(fb):
            canon = registry.canonical_name(fb)
            _log.warning(
                "Font %r and its configured substitutes are unavailable; "
                "using global fallback %r.",
                family,
                canon,
            )
            return canon, True

    _log.warning(
        "Font %r is unavailable and no configured fallback was found on system.",
        family,
    )
    return family, False


# ---------------------------------------------------------------------------
# DOCX XML normalization (materializes resolved fonts into styles.xml & runs)
# ---------------------------------------------------------------------------

_THEME_ATTRS = ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme")


def _write_rfonts(rfonts_el: etree._Element, resolved: ResolvedFonts) -> None:
    for attr in _THEME_ATTRS:
        rfonts_el.attrib.pop(_w(attr), None)
    if resolved.ascii:
        rfonts_el.set(_w("ascii"), resolved.ascii)
    if resolved.hAnsi:
        rfonts_el.set(_w("hAnsi"), resolved.hAnsi)
    if resolved.eastAsia:
        rfonts_el.set(_w("eastAsia"), resolved.eastAsia)
    if resolved.cs:
        rfonts_el.set(_w("cs"), resolved.cs)


def _map_resolved_to_available(
    resolved: ResolvedFonts,
    registry: FontRegistry,
    sub_config: dict,
    cache: Dict[str, str],
) -> ResolvedFonts:
    def _avail(name: Optional[str]) -> Optional[str]:
        if not name:
            return None
        if name not in cache:
            eff, _ = resolve_available_font(name, registry, sub_config)
            cache[name] = eff
        return cache[name]

    return ResolvedFonts(
        ascii=_avail(resolved.ascii),
        hAnsi=_avail(resolved.hAnsi),
        eastAsia=_avail(resolved.eastAsia),
        cs=_avail(resolved.cs),
    )


@dataclass
class NormalizedDocxResult:
    docx_bytes: bytes
    theme_fonts: ThemeFontMap
    style_index: StyleIndex
    registry: FontRegistry
    sub_config: dict
    embedded_fonts: Dict[str, Dict[Tuple[bool, bool], Path]]
    font_map_cache: Dict[str, str]


def normalize_docx_fonts(
    data: bytes,
    *,
    embedded_dir: Optional[Path] = None,
    sub_config_path: Optional[Path] = None,
    registry: Optional[FontRegistry] = None,
) -> NormalizedDocxResult:
    """
    Parse theme fonts, style inheritance, and embedded fonts from *data* (.docx),
    resolve every style and run's font family (applying the substitution map if
    unavailable), and return patched DOCX bytes with explicit ``w:rFonts``.
    """
    sub_config = load_substitution_config(sub_config_path)
    base_registry = registry or get_system_font_registry()
    global_default = sub_config.get("global_default", "Calibri")

    buf_in = io.BytesIO(data)
    with zipfile.ZipFile(buf_in, "r") as zf:
        theme_fonts = load_theme_fonts(zf)
        style_index = load_styles(zf)

        embedded: Dict[str, Dict[Tuple[bool, bool], Path]] = {}
        if embedded_dir is not None:
            embedded = extract_embedded_fonts(zf, embedded_dir)
        active_registry = base_registry.with_embedded(embedded) if embedded else base_registry
        avail_cache: Dict[str, str] = {}

        patched_files: Dict[str, bytes] = {}

        # 1. Normalize word/styles.xml so each style's own rFonts (major vs minor)
        #    is materialized without inheriting Normal's resolved literal font.
        if "word/styles.xml" in zf.namelist():
            styles_root = etree.fromstring(zf.read("word/styles.xml"))
            for st_el in styles_root.findall(_w("style")):
                sid = st_el.get(_w("styleId"))
                if not sid:
                    continue
                resolved = resolve_style_fonts(
                    sid,
                    style_index,
                    theme_fonts,
                    global_default=global_default,
                    warn_on_default=False,
                )
                effective = _map_resolved_to_available(
                    resolved, active_registry, sub_config, avail_cache
                )
                rpr = st_el.find(_w("rPr"))
                if rpr is None:
                    rpr = etree.SubElement(st_el, _w("rPr"))
                rfonts = rpr.find(_w("rFonts"))
                if rfonts is None:
                    rfonts = etree.SubElement(rpr, _w("rFonts"))
                _write_rfonts(rfonts, effective)

            # Also normalize docDefaults/rPrDefault
            dd_rpr = styles_root.find(f"{_w('docDefaults')}/{_w('rPrDefault')}/{_w('rPr')}")
            if dd_rpr is not None:
                rfonts = dd_rpr.find(_w("rFonts"))
                if rfonts is not None:
                    dd_res = resolve_rfonts_element(rfonts, theme_fonts)
                    dd_eff = _map_resolved_to_available(
                        dd_res, active_registry, sub_config, avail_cache
                    )
                    _write_rfonts(rfonts, dd_eff)

            patched_files["word/styles.xml"] = etree.tostring(
                styles_root, xml_declaration=True, encoding="UTF-8", standalone=True
            )

        # 2. Normalize runs in document.xml, headers, and footers
        xml_parts = [
            name
            for name in zf.namelist()
            if name == "word/document.xml"
            or (name.startswith("word/header") and name.endswith(".xml"))
            or (name.startswith("word/footer") and name.endswith(".xml"))
        ]
        for part_name in xml_parts:
            part_root = etree.fromstring(zf.read(part_name))
            for idx, para in enumerate(part_root.findall(f".//{_w('p')}")):
                for run in para.findall(f".//{_w('r')}"):
                    resolved = resolve_run_fonts(
                        run,
                        para,
                        style_index,
                        theme_fonts,
                        global_default=global_default,
                        para_label=f"{part_name}#p{idx}",
                    )
                    effective = _map_resolved_to_available(
                        resolved, active_registry, sub_config, avail_cache
                    )
                    rpr = run.find(_w("rPr"))
                    if rpr is None:
                        rpr = etree.SubElement(run, _w("rPr"))
                        run.insert(0, rpr)
                    rfonts = rpr.find(_w("rFonts"))
                    if rfonts is None:
                        rfonts = etree.SubElement(rpr, _w("rFonts"))
                    _write_rfonts(rfonts, effective)

            patched_files[part_name] = etree.tostring(
                part_root, xml_declaration=True, encoding="UTF-8", standalone=True
            )

        # 3. Repackage DOCX
        buf_out = io.BytesIO()
        with zipfile.ZipFile(buf_out, "w", zipfile.ZIP_DEFLATED) as zout:
            for item in zf.infolist():
                if item.filename in patched_files:
                    zout.writestr(item, patched_files[item.filename])
                else:
                    zout.writestr(item, zf.read(item.filename))

    return NormalizedDocxResult(
        docx_bytes=buf_out.getvalue(),
        theme_fonts=theme_fonts,
        style_index=style_index,
        registry=active_registry,
        sub_config=sub_config,
        embedded_fonts=embedded,
        font_map_cache=avail_cache,
    )
