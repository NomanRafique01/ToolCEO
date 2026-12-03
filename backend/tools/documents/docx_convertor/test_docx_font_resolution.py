"""
Regression tests for DOCX theme font resolution, style inheritance,
font availability/substitution, embedded font extraction, and DOCX->PDF
heading font preservation.
"""

from __future__ import annotations

import io
import logging
import sys
import tempfile
import unittest
import uuid
import zipfile
from pathlib import Path

import pymupdf

# Ensure backend/ is on sys.path
_BACKEND_DIR = Path(__file__).resolve().parents[3]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from tools.documents.docx_convertor.engine import convert_docx
from tools.documents.docx_convertor.font_resolver import (
    FontRegistry,
    ThemeFontMap,
    extract_embedded_fonts,
    load_styles,
    load_substitution_config,
    load_theme_fonts,
    normalize_docx_fonts,
    resolve_available_font,
    resolve_run_fonts,
    resolve_style_fonts,
)


# ---------------------------------------------------------------------------
# Helpers to construct minimal valid OOXML .docx archives in-memory
# ---------------------------------------------------------------------------

_CONTENT_TYPES_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
</Types>"""

_ROOT_RELS_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""


def _doc_rels_xml(theme_target: str = "theme/theme1.xml") -> str:
    return f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="{theme_target}"/>
</Relationships>"""


def _theme_xml(
    major_latin: str = "Aptos Display",
    minor_latin: str = "Aptos",
    major_ea: str = "MS Gothic",
    minor_ea: str = "Yu Mincho",
    major_cs: str = "Arial",
    minor_cs: str = "Times New Roman",
) -> str:
    return f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme">
  <a:themeElements>
    <a:fontScheme name="Office">
      <a:majorFont>
        <a:latin typeface="{major_latin}"/>
        <a:ea typeface="{major_ea}"/>
        <a:cs typeface="{major_cs}"/>
      </a:majorFont>
      <a:minorFont>
        <a:latin typeface="{minor_latin}"/>
        <a:ea typeface="{minor_ea}"/>
        <a:cs typeface="{minor_cs}"/>
      </a:minorFont>
    </a:fontScheme>
  </a:themeElements>
</a:theme>"""


_STYLES_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:asciiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia" w:hAnsiTheme="minorHAnsi" w:cstheme="minorBidi"/>
        <w:sz w:val="22"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault/>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr>
      <w:spacing w:before="0" w:after="160"/>
    </w:pPr>
    <w:rPr>
      <w:rFonts w:asciiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia" w:hAnsiTheme="minorHAnsi" w:cstheme="minorBidi"/>
      <w:sz w:val="22"/>
      <w:color w:val="222222"/>
    </w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr>
      <w:spacing w:before="360" w:after="80"/>
    </w:pPr>
    <w:rPr>
      <w:rFonts w:asciiTheme="majorHAnsi" w:eastAsiaTheme="majorEastAsia" w:hAnsiTheme="majorHAnsi" w:cstheme="majorBidi"/>
      <w:b/>
      <w:sz w:val="40"/>
      <w:color w:val="0F4761"/>
    </w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr>
      <w:spacing w:before="240" w:after="60"/>
    </w:pPr>
    <w:rPr>
      <w:rFonts w:asciiTheme="majorHAnsi" w:eastAsiaTheme="majorEastAsia" w:hAnsiTheme="majorHAnsi" w:cstheme="majorBidi"/>
      <w:b/>
      <w:i/>
      <w:sz w:val="32"/>
      <w:color w:val="1F4E79"/>
    </w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Heading2"/>
    <w:pPr>
      <w:spacing w:before="160" w:after="40"/>
    </w:pPr>
    <w:rPr>
      <w:i w:val="0"/>
      <w:sz w:val="26"/>
      <w:color w:val="2E75B6"/>
    </w:rPr>
  </w:style>
</w:styles>"""


_DOCUMENT_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Chapter One Heading</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:t>Section Two Subheading</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading3"/></w:pPr>
      <w:r><w:t>Subsection Three Heading</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Normal"/></w:pPr>
      <w:r><w:t>Regular body paragraph text.</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Normal"/></w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/></w:rPr>
        <w:t>Literal monospace override.</w:t>
      </w:r>
    </w:p>
  </w:body>
</w:document>"""


def _build_test_docx(
    theme_xml: str | None = None,
    styles_xml: str = _STYLES_XML,
    document_xml: str = _DOCUMENT_XML,
    theme_path: str = "word/theme/theme1.xml",
    theme_target: str = "theme/theme1.xml",
    extra_files: dict[str, bytes] | None = None,
) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", _CONTENT_TYPES_XML)
        zf.writestr("_rels/.rels", _ROOT_RELS_XML)
        zf.writestr("word/_rels/document.xml.rels", _doc_rels_xml(theme_target))
        zf.writestr("word/styles.xml", styles_xml)
        zf.writestr("word/document.xml", document_xml)
        if theme_xml is not None:
            zf.writestr(theme_path, theme_xml)
        if extra_files:
            for k, v in extra_files.items():
                zf.writestr(k, v)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Unit tests: Theme resolution, Priority, Inheritance, Embedded & Substitution
# ---------------------------------------------------------------------------

class TestDocxFontResolution(unittest.TestCase):
    def test_theme_font_resolution_including_custom_rel_path(self):
        docx_bytes = _build_test_docx(
            theme_xml=_theme_xml("Aptos Display", "Aptos", "MS Gothic", "Yu Mincho", "Arial", "Times New Roman"),
            theme_path="word/theme/theme2.xml",
            theme_target="theme/theme2.xml",
        )
        with zipfile.ZipFile(io.BytesIO(docx_bytes), "r") as zf:
            tf = load_theme_fonts(zf)
            self.assertEqual(tf.theme_path, "word/theme/theme2.xml")
            self.assertEqual(tf.resolve_theme_ref("majorHAnsi"), "Aptos Display")
            self.assertEqual(tf.resolve_theme_ref("minorHAnsi"), "Aptos")
            self.assertEqual(tf.resolve_theme_ref("majorEastAsia"), "MS Gothic")
            self.assertEqual(tf.resolve_theme_ref("minorEastAsia"), "Yu Mincho")
            self.assertEqual(tf.resolve_theme_ref("majorBidi"), "Arial")
            self.assertEqual(tf.resolve_theme_ref("minorBidi"), "Times New Roman")

    def test_style_inheritance_keeps_major_and_minor_distinct(self):
        docx_bytes = _build_test_docx(theme_xml=_theme_xml("Aptos Display", "Aptos"))
        with zipfile.ZipFile(io.BytesIO(docx_bytes), "r") as zf:
            tf = load_theme_fonts(zf)
            styles = load_styles(zf)

        normal = resolve_style_fonts("Normal", styles, tf)
        h1 = resolve_style_fonts("Heading1", styles, tf)
        h2 = resolve_style_fonts("Heading2", styles, tf)
        h3 = resolve_style_fonts("Heading3", styles, tf)  # basedOn Heading2, no rFonts of its own

        self.assertEqual(normal.primary_latin, "Aptos")
        self.assertEqual(h1.primary_latin, "Aptos Display")
        self.assertEqual(h2.primary_latin, "Aptos Display")
        self.assertEqual(h3.primary_latin, "Aptos Display")

    def test_font_resolution_priority_literal_over_theme_and_warning_on_default(self):
        from lxml import etree
        from tools.documents.docx_convertor.font_resolver import _w

        docx_bytes = _build_test_docx(theme_xml=_theme_xml("Aptos Display", "Aptos"))
        with zipfile.ZipFile(io.BytesIO(docx_bytes), "r") as zf:
            tf = load_theme_fonts(zf)
            styles = load_styles(zf)
            doc_root = etree.fromstring(zf.read("word/document.xml"))

        paras = doc_root.findall(f".//{_w('p')}")
        r_h1 = resolve_run_fonts(paras[0].find(_w("r")), paras[0], styles, tf)
        self.assertEqual(r_h1.primary_latin, "Aptos Display")

        r_lit = resolve_run_fonts(paras[4].find(_w("r")), paras[4], styles, tf)
        self.assertEqual(r_lit.primary_latin, "Consolas")

        empty_styles = load_styles(
            zipfile.ZipFile(
                io.BytesIO(
                    _build_test_docx(
                        styles_xml="<w:styles xmlns:w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'/>"
                    )
                )
            )
        )
        with self.assertLogs("tools.documents.docx_convertor.font_resolver", level=logging.WARNING) as cm:
            r_fallback = resolve_run_fonts(
                paras[0].find(_w("r")),
                paras[0],
                empty_styles,
                ThemeFontMap(),
                global_default="Calibri",
                para_label="document.xml#p0",
            )
        self.assertEqual(r_fallback.primary_latin, "Calibri")
        self.assertTrue(
            any("document.xml#p0" in msg and "Heading1" in msg for msg in cm.output)
        )

    def test_embedded_odttf_font_extraction_and_registry(self):
        font_guid = "12345678-1234-5678-90AB-CDEF12345678"
        guid = uuid.UUID(font_guid)
        key_bytes = guid.bytes_le[::-1]
        fake_ttf = b"\x00\x01\x00\x00" + b"FAKE_TTF_PAYLOAD_" * 4
        obfuscated = bytearray(fake_ttf)
        for i in range(min(32, len(obfuscated))):
            obfuscated[i] ^= key_bytes[i % 16]

        font_table_xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
         xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:font w:name="Aptos Display">
    <w:embedRegular r:id="rId1" w:fontKey="{{{font_guid}}}"/>
  </w:font>
</w:fonts>"""
        font_table_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font1.odttf"/>
</Relationships>"""

        docx_bytes = _build_test_docx(
            theme_xml=_theme_xml("Aptos Display", "Aptos"),
            extra_files={
                "word/fontTable.xml": font_table_xml.encode("utf-8"),
                "word/_rels/fontTable.xml.rels": font_table_rels.encode("utf-8"),
                "word/fonts/font1.odttf": bytes(obfuscated),
            },
        )
        with tempfile.TemporaryDirectory() as tmp_dir:
            with zipfile.ZipFile(io.BytesIO(docx_bytes), "r") as zf:
                extracted = extract_embedded_fonts(zf, Path(tmp_dir))

            self.assertIn("aptos display", extracted)
            out_file = extracted["aptos display"][(False, False)]
            self.assertEqual(out_file.read_bytes(), fake_ttf)

    def test_substitution_map_resolves_missing_theme_font(self):
        cfg = load_substitution_config()
        reg = FontRegistry()
        eff, was_sub = resolve_available_font("Aptos Display", reg, cfg)
        if reg.has_family("Aptos Display"):
            self.assertEqual(eff, "Aptos Display")
            self.assertFalse(was_sub)
        else:
            expected_candidates = [c.lower() for c in cfg["substitutions"]["Aptos Display"]]
            self.assertIn(eff.lower(), expected_candidates)
            self.assertTrue(was_sub)

    def test_docx_to_pdf_preserves_heading_fonts_and_properties(self):
        docx_bytes = _build_test_docx(theme_xml=_theme_xml("Aptos Display", "Aptos"))

        norm = normalize_docx_fonts(docx_bytes)
        expected_heading_family = norm.font_map_cache["Aptos Display"]
        expected_body_family = norm.font_map_cache["Aptos"]

        pdf_bytes = convert_docx(docx_bytes, "pdf")
        self.assertTrue(pdf_bytes.startswith(b"%PDF"))

        doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
        self.assertGreaterEqual(len(doc), 1)

        embedded_font_names = [f[3] for f in doc[0].get_fonts()]
        self.assertTrue(
            any(expected_heading_family.lower() in fname.lower() for fname in embedded_font_names),
            f"Expected heading font {expected_heading_family!r} in PDF fonts {embedded_font_names}",
        )
        self.assertTrue(
            any(expected_body_family.lower() in fname.lower() for fname in embedded_font_names),
            f"Expected body font {expected_body_family!r} in PDF fonts {embedded_font_names}",
        )

        spans = []
        for block in doc[0].get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                for span in line.get("spans", []):
                    if span["text"].strip():
                        spans.append(span)

        def _find_span(substr: str) -> dict:
            for s in spans:
                if substr in s["text"]:
                    return s
            self.fail(f"Span containing {substr!r} not found in PDF")

        h1 = _find_span("Chapter One Heading")
        h2 = _find_span("Section Two Subheading")
        h3 = _find_span("Subsection Three Heading")
        body = _find_span("Regular body paragraph text")
        lit = _find_span("Literal monospace override")

        self.assertIn(expected_heading_family.lower(), h1["font"].lower())
        self.assertIn(expected_heading_family.lower(), h2["font"].lower())
        self.assertIn(expected_heading_family.lower(), h3["font"].lower())
        self.assertIn(expected_body_family.lower(), body["font"].lower())
        self.assertIn("consolas", lit["font"].lower())

        self.assertAlmostEqual(h1["size"], 20.0, delta=0.5)
        self.assertAlmostEqual(h2["size"], 16.0, delta=0.5)
        self.assertAlmostEqual(h3["size"], 13.0, delta=0.5)
        self.assertAlmostEqual(body["size"], 11.0, delta=0.5)

        self.assertEqual(h1["color"], 0x0F4761)
        self.assertEqual(h2["color"], 0x1F4E79)
        self.assertEqual(h3["color"], 0x2E75B6)

        self.assertTrue(bool(h1["flags"] & 16))
        self.assertFalse(bool(h1["flags"] & 2))
        self.assertTrue(bool(h2["flags"] & 16))
        self.assertTrue(bool(h2["flags"] & 2))
        self.assertTrue(bool(h3["flags"] & 16))
        self.assertFalse(bool(h3["flags"] & 2))

        self.assertLess(h1["bbox"][1], h2["bbox"][1])
        self.assertLess(h2["bbox"][1], h3["bbox"][1])
        self.assertLess(h3["bbox"][1], body["bbox"][1])


if __name__ == "__main__":
    unittest.main()
