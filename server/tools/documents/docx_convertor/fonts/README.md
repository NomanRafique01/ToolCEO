# Bundled Fonts for DOCX → PDF Conversion

Place `.ttf`, `.otf`, or `.ttc` font files in this directory to guarantee exact
font-family fidelity (e.g., `Aptos`, `Aptos Display`, `Aptos Serif`) without
relying on OS-level font installation or falling back to `font_substitution.json`.

For example, to enable exact rendering of Microsoft Office 2024+ default theme
fonts on systems where they are not installed:

- `Aptos.ttf`, `Aptos-Bold.ttf`, `Aptos-Italic.ttf`, `Aptos-BoldItalic.ttf`
- `Aptos-Display.ttf`, `Aptos-Display-Bold.ttf`, `Aptos-Display-Italic.ttf`, `Aptos-Display-BoldItalic.ttf`

Fonts in this directory are indexed automatically by `font_resolver.py` and take
priority over system-installed fonts and the substitution map.
