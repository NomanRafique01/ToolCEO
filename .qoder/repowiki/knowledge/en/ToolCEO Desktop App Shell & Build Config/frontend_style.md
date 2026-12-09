# Frontend Style System

## Approach

The ToolCEO Electron app uses a **plain-CSS design system** with no preprocessor, no component library, and no build-time CSS pipeline. Styles are authored as `.css` files loaded in a fixed order from `frontend/index.html`. The visual identity is a dark theme built on a desaturated jewel-teal accent (`#00C4A7`) over layered surface tones.

## Key Files

- `frontend/styles/base.css` — global reset, font-face declarations (Plus Jakarta Sans, JetBrains Mono), and the single source of truth for all design tokens via CSS custom properties on `:root`.
- `frontend/styles/layout.css` — top-level structural shells (`#topbar`, `#sidebar`, `#main-content`) plus the shared `.btn-add-files` primary button.
- `frontend/styles/cards.css` — the universal card design system (`tool-card`, `fmt-card`, `tools-grid`, `fmt-grid`) that enforces pixel-identical dimensions across every tool category.
- `frontend/styles/sidebar.css` — logo area, navigation sections/items, and offline status card.
- `frontend/index.html` — authoritative stylesheet load order (base → layout → sidebar → dashboard → documents → audio → cards → mobile_transfer → per-tool styles).
- `frontend/mobile/mobile_upload.css` / `frontend/mobile/mobile_upload.js` — separate mobile upload UI.
- `frontend/tools/*/shared/ebook_base.css` — shared eBook conversion panel styles.
- Per-tool directories under `frontend/tools/` each carry a sibling `.css` file (e.g. `pdf_tools/splitter/splitter.css`).

## Architecture & Conventions

### Design Tokens (CSS Custom Properties)

All visual values flow through `:root` variables declared in `base.css`:

- **Surfaces**: `--bg-primary` (deepest void) → `--bg-sidebar` → `--bg-surface` → `--bg-card` → `--bg-surface-pop` (a 4-tier elevation model described as "Surface 0" through "Surface 4").
- **Accent**: `--accent` / `--accent-hover` / `--accent-subtle` / `--accent-glow` (purged to `none`).
- **Status**: `--status-success` (#10B981), `--status-warning` (#F59E0B), `--status-danger` (#EF4444).
- **Typography**: `--text-primary` (#EDECE8, 96% contrast), `--text-muted`, `--text-subtle`; type scale tokens `--fs-display` (28px) down to `--fs-badge` (10px); line-height tokens `--lh-*`; weight tokens `--fw-regular`/`--fw-medium`/`--fw-semibold`; letter-spacing tokens `--ls-tight` … `--ls-wide`.
- **Motion**: Kowalski motion tokens `--ease-out`, `--ease-micro`, `--duration-micro` (120ms), `--duration-fast` (160ms), `--duration-normal` (220ms).
- **Layout**: `--sidebar-width: 220px`, `--header-height: 80px`, `--titlebar-height: 80px`.

Fonts are embedded as WOFF2 via `@font-face` (Plus Jakarta Sans Regular/Medium/SemiBold; JetBrains Mono Medium) with `font-display: swap`.

### Global Reset & Accessibility

`base.css` applies a universal `box-sizing: border-box` + margin/padding reset, forces input/button/select/textarea to inherit font family/size, and includes a `prefers-reduced-motion: reduce` media query that sets all animation/transition durations to `0.01ms !important` and scroll-behavior to `auto`.

### Layout Model

- Fixed topbar (`#topbar`) at `var(--header-height)` with `-webkit-app-region: drag` for Electron title-bar integration.
- Fixed sidebar (`#sidebar`) at `var(--sidebar-width)` beneath the header.
- Scrollable main content (`#main-content`) filling the remaining viewport with a styled WebKit scrollbar.
- Header height is the single source of truth, shared between topbar and sidebar logo.

### Card System

`cards.css` defines two parallel selector families (`tool-card` / `fmt-card`, `tools-grid` / `fmt-grid`) using `!important` rules to guarantee pixel-identical 140×140px cards with 12px radius, 14px gap grids, and consistent icon boxes (36×36, 22px SVG). Hovering changes border to `var(--fmt-color, var(--accent))` and background to `var(--fmt-bg, var(--accent-subtle))`, allowing per-category color overrides via CSS custom properties on parent containers. States include `:hover`, `:active` (scale 0.985), `:focus-visible`, `.selected`, `.disabled`.

### Load Order Contract

`index.html` comments explicitly document the intentional cascade order: base → layout → sidebar → dashboard → documents → audio → cards → mobile_transfer → tool-specific sheets. This ordering ensures the token layer loads first and component layers can safely override.

### Responsive Strategy

No responsive breakpoints exist in the core stylesheets. A dedicated mobile path lives under `frontend/mobile/` (`mobile_upload.css`, `mobile_upload.js`) rather than media queries, indicating a platform-split strategy for phone vs. desktop layouts.

## Conventions Observed

- All colors, sizes, fonts, and spacing go through CSS custom properties from `base.css`; hard-coded color literals appear only in isolated inline `<style>` blocks (e.g., splash loading animation in `index.html`).
- Each tool directory pairs a `.js` logic file with a sibling `.css` stylesheet of the same name.
- Shared component classes (`tool-card`, `fmt-card`, `tools-grid`, `fmt-grid`) are reused across categories rather than duplicating card markup/styling.
- Primary interactive elements use the shared `.btn-add-files` class from `layout.css` for consistent teal-button styling with focus-visible outlines.
- Sidebar navigation items follow a uniform pattern: flex row, 36px height, left-border highlight on hover, rounded 6px corners.
- Scrollbars are styled consistently via `::-webkit-scrollbar` selectors in layout and sidebar files.
- The theme is intentionally dark with high-contrast cream text (`#EDECE8`); light themes are not present in the codebase.

## Constraints

- No SCSS, Sass, PostCSS, Tailwind, or CSS-in-JS tooling is configured; the project ships raw `.css` files directly from `frontend/styles/`.
- There is no CSS linter, style guide enforcement, or automated consistency check visible in the repository configuration.
- The `!important` usage in `cards.css` is deliberate to enforce pixel-identical card dimensions across every tool category, as documented in the file's own header comment.
- Font assets are bundled locally under `frontend/assets/fonts/` and referenced via relative paths, making the app fully offline-capable for typography.