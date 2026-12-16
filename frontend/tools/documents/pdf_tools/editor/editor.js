/**
 * tools/documents/pdf_tools/editor/editor.js
 *
 * Owns the Edit PDF load flow: PDF scan, page grid, and in-browser page
 * editor canvas. Final PDF export is intentionally left for the next step.
 */

import { pushNotification } from '../../../../scripts/notificationStore.js';
import { getActiveTool, setBgJob, getBgJob, syncBgJobBar, clearBgJob } from '../../../../scripts/toolstate.js';
import {
  showScanProgress,
  showProgress,
  updateProgress,
  resetZoneContent,
  showDownloadBlobCard,
  showError,
} from '../../../shared/progress.js';
import { ensurePdfJs, loadPdfDocument, getOfflinePdfInfo, yieldToMain } from '../../../shared/pdfRenderer.js';
import { showConfirmModal } from '../../../shared/confirmModal.js';
import { closePdfPagePreview, openPdfPagePreview, isPreviewOpenFor } from '../../../shared/pdfPagePreview.js';
import { ScrollToStartButton } from '../../../shared/ScrollToStartButton.js';
import {
  Canvas as FabricCanvas,
  Circle,
  Control,
  FabricImage,
  Group,
  IText,
  Textbox,
  Line,
  Path,
  PencilBrush,
  Rect,
  Shadow,
  Triangle,
  controlsUtils,
  util as fabricUtil,
} from '../../../../vendor/fabric/index.min.mjs';

const BACKEND = 'http://127.0.0.1:8765';
const EDITOR_COLOR = '#00E5C0';
function _safeCursorColor(color) {
  return /^#[0-9a-f]{6}$/i.test(String(color || '').trim()) ? color : '#00E5C0';
}

function _buildPenCursor(color) {
  const c = _safeCursorColor(color);
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28" fill="none">',
    '<path d="M19.5 3.5a2.3 2.3 0 0 1 3.3 3.3L9.8 19.8 6.5 16.5 19.5 3.5Z" fill="#0F172A" stroke="#FFFFFF" stroke-width="1.5" stroke-linejoin="round"/>',
    `<path d="M17.4 5.6 11.4 11.6l3.3 3.3 6-6-3.3-3.3Z" fill="${c}"/>`,
    '<path d="M18.2 4.8 21.5 8.1" stroke="#FFFFFF" stroke-width="1.2" stroke-linecap="round"/>',
    '<path d="M6.5 16.5 4.2 22.8l5.6-3-3.3-3.3Z" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.2" stroke-linejoin="round"/>',
    `<path d="M5.2 20.1 4.2 22.8l2.5-1.3-1.5-1.4Z" fill="${c}"/>`,
    '</svg>',
  ].join('');
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 4 23, crosshair`;
}

function _buildHighlighterCursor(color) {
  const c = _safeCursorColor(color);
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28" fill="none">',
    '<path d="m16.5 4.5 7 7-11 11H5.5v-7l11-11Z" fill="#0F172A" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"/>',
    `<path d="m13.8 7.2 7 7" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`,
    `<path d="m5.5 19.5-2.5 3.5h5l2-2-4.5-1.5Z" fill="${c}" stroke="#FFFFFF" stroke-width="1" stroke-linejoin="round"/>`,
    '</svg>',
  ].join('');
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 3 23, crosshair`;
}

const TOOL_DEFAULTS = {
  pen:         { minW: 1, maxW: 24, width: 3,  minO: 10, maxO: 100, opacity: 100 },
  highlighter: { minW: 8, maxW: 48, width: 18, minO: 15, maxO: 80,  opacity: 40 },
  eraser:      { minW: 6, maxW: 80, width: 20, minO: 10, maxO: 100, opacity: 100 },
};

const PDFJS_URL = '../../../../vendor/pdfjs/pdf.min.js';
const PDFJS_WORKER_URL = '../../../../vendor/pdfjs/pdf.worker.min.js';
const THUMBNAIL_SCALE = 1.5;
const EDIT_PAGE_MAX_WIDTH = 1920;   // HD: Full-HD width baseline
const EDIT_PAGE_MAX_HEIGHT = 2560;  // HD: Full-HD height baseline

const BRUSH_SIZES = { thin: 2, medium: 5, thick: 9 };
const FONT_SIZES = [10, 12, 14, 18, 24, 32, 36, 48, 64];
const PALETTE = [
  ['#000000', 'Black'],
  ['#FFFFFF', 'White'],
  ['#EF4444', 'Red'],
  ['#22C55E', 'Green'],
  ['#FACC15', 'Yellow'],
  ['#F97316', 'Orange'],
  ['#00E5C0', 'Teal'],
  ['#EC4899', 'Pink'],
  ['#6B7280', 'Grey'],
];

const TOOL_LABELS = {
  pen: 'Pen',
  highlighter: 'Highlighter',
  eraser: 'Eraser',
  text: 'Text',
  rect: 'Rectangle',
  ellipse: 'Circle',
  line: 'Line',
  arrow: 'Arrow',
};

const FONT_FAMILIES = [
  'Arial',
  'Times New Roman',
  'Georgia',
  'Courier New',
  'Segoe UI',
  'Verdana',
  'Trebuchet MS',
  'Impact',
  'Inter',
  'Roboto',
];

let _selectedFile = null;
let _pageCount = 0;
let _pages = [];
let _sessionId = null;
let _selectedPage = null;
let _activeContainer = null;
let _editorState = null;
let _pdfDoc = null;
let _pdfLoadPromise = null;
let _renderToken = 0;
let _pageInitToken = 0;
let _loadingToolId = null;
let _scrollToStartBtn = null;

document.addEventListener('progress-cancelled', (event) => {
  if (!_loadingToolId || event.detail?.toolId !== _loadingToolId) return;
  _loadingToolId = null;
  removeEditorPanel();
});

function _isPdfFile(file) {
  if (!file) return false;
  const name = (file.name || '').toLowerCase();
  return name.endsWith('.pdf') || file.type === 'application/pdf';
}

function _escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function _thumbnailDataUri(thumbnail) {
  if (!thumbnail) return null;
  return thumbnail.startsWith('data:image/')
    ? thumbnail
    : `data:image/png;base64,${thumbnail}`;
}

function _ensurePdfJs() {
  return ensurePdfJs();
}

function _fallbackPdfIcon(color) {
  return `<svg class="dz-pdf-thumb-icon" viewBox="0 0 90 116" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="90" height="116" fill="#ffffff"/>
    <polygon points="62,0 90,28 62,28" fill="#e0e0e0"/>
    <polyline points="62,0 62,28 90,28" fill="none" stroke="#cccccc" stroke-width="1"/>
    <rect x="0" y="42" width="90" height="26" fill="${color}"/>
    <text x="45" y="60" font-family="Arial,sans-serif" font-size="14" font-weight="bold"
          fill="#ffffff" text-anchor="middle" dominant-baseline="middle">PDF</text>
    <line x1="12" y1="80" x2="78" y2="80" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
    <line x1="12" y1="89" x2="78" y2="89" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
    <line x1="12" y1="98" x2="55" y2="98" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
  </svg>`;
}

function _showPdfThumbnail(zone, file, color, dataUri = null) {
  if (!zone || !file) return;
  zone.querySelectorAll('.dz-editor-thumb-wrap').forEach((thumb) => thumb.remove());

  const thumbContent = dataUri
    ? `<img class="dz-pdf-thumb-img" src="${dataUri}" alt="PDF preview" draggable="false" />`
    : _fallbackPdfIcon(color);

  const wrap = document.createElement('div');
  wrap.className = 'dz-pdf-thumb-wrap dz-editor-thumb-wrap';
  wrap.innerHTML = `
    <div class="dz-pdf-thumb-card">
      <div class="dz-pdf-thumb-frame" style="border: 2px solid ${color}; box-shadow: 0 4px 18px rgba(0,0,0,0.45);">
        ${thumbContent}
      </div>
      <button class="dz-pdf-thumb-remove dz-editor-thumb-remove" title="Remove file" style="--thumb-color:${color}" aria-label="Remove file">&#x2715;</button>
    </div>
    <span class="dz-pdf-thumb-name">${_escHtml(file.name)}</span>`;

  zone.classList.add('dz-has-thumb');
  zone.appendChild(wrap);

  wrap.querySelector('.dz-editor-thumb-remove').addEventListener('click', (e) => {
    e.stopPropagation();
    removeEditorPanel();
    resetZoneContent(zone);
    const activeTool = getActiveTool();
    if (activeTool) {
      import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
        if (_updateDropZoneForTool) _updateDropZoneForTool(activeTool);
      }).catch(() => {});
    }
  });
}

function _buildToolbarHTML() {
  const colorSwatches = PALETTE.map(([hex, name]) => `
    <button type="button" class="ed-swatch${hex === '#000000' ? ' active' : ''}" data-color="${hex}" title="${name}" aria-label="${name}" style="background:${hex}"></button>
  `).join('');

  const icon = {
    pen: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    highlighter: '<svg viewBox="0 0 24 24"><path d="m9 11 6 6"/><path d="m5 19 4-4"/><path d="m14 4 6 6-9 9H5v-6Z"/><path d="M19 15v4"/></svg>',
    eraser: '<svg viewBox="0 0 24 24"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>',
    text: '<svg viewBox="0 0 24 24"><path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/></svg>',
    rect: '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12" rx="2"/></svg>',
    ellipse: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/></svg>',
    line: '<svg viewBox="0 0 24 24"><path d="M5 19 19 5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24"><path d="M5 19 19 5"/><path d="M10 5h9v9"/></svg>',
    image: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m21 15-5-5L5 19"/></svg>',
    undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-2"/></svg>',
    redo: '<svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h2"/></svg>',
    clear: '<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>',
    delete: '<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>',
  };

  return `
    <div class="ed-section">
      <div class="ed-section-title">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 20h9"/>
          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>
        </svg>
        Draw
      </div>
      <div class="ed-tool-row">
        <button type="button" class="ed-tool-btn active" data-tool="pen" title="Pen">${icon.pen}<span>Pen</span></button>
        <button type="button" class="ed-tool-btn" data-tool="highlighter" title="Highlighter">${icon.highlighter}<span>Highlighter</span></button>
        <button type="button" class="ed-tool-btn" data-tool="eraser" title="Eraser">${icon.eraser}<span>Eraser</span></button>
      </div>
      <label class="ed-label">Width <span id="ed-brush-width-val">3px</span></label>
      <input type="range" class="ed-slider" id="ed-brush-width" min="1" max="24" value="3" />
      <div class="ed-opacity-group" id="ed-opacity-group">
        <label class="ed-label">Opacity <span id="ed-opacity-val">100%</span></label>
        <input type="range" class="ed-slider" id="ed-opacity" min="10" max="100" value="100" />
      </div>
    </div>

    <div class="ed-section">
      <div class="ed-section-title">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/>
        </svg>
        Color
      </div>
      <div class="ed-swatches">${colorSwatches}</div>
      <div class="ed-color-picker" id="ed-color-picker">
        <button type="button" class="ed-color-trigger" id="ed-color-trigger" aria-haspopup="dialog" aria-expanded="false">
          <span class="ed-color-preview" id="ed-current-color" style="background:#000000"></span>
          <span class="ed-color-trigger-label">Custom color</span>
          <svg class="ed-color-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <div class="ed-color-popover" id="ed-color-popover" role="dialog" aria-label="Custom color" hidden>
          <div class="ed-color-wheel" id="ed-color-wheel">
            <span class="ed-color-wheel-shade" id="ed-color-wheel-shade"></span>
            <span class="ed-color-wheel-handle" id="ed-color-wheel-handle"></span>
          </div>
          <label class="ed-color-brightness">
            <span class="ed-color-brightness-label">Brightness</span>
            <input type="range" class="ed-color-brightness-range" id="ed-color-brightness" min="0" max="100" value="0" />
          </label>
        </div>
      </div>
    </div>

    <div class="ed-section">
      <div class="ed-section-title">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="4 7 4 4 20 4 20 7"/>
          <line x1="9" y1="20" x2="15" y2="20"/>
          <line x1="12" y1="4" x2="12" y2="20"/>
        </svg>
        Text
      </div>
      <button type="button" class="ed-wide-btn" data-tool="text" title="Add Text">${icon.text}<span>Add Text</span></button>
      
      <div class="ed-custom-select" id="ed-font-family-select">
        <button type="button" class="ed-custom-select-trigger" id="ed-font-family-trigger" aria-haspopup="listbox" aria-expanded="false">
          <span class="ed-custom-select-value" id="ed-font-family-label">Arial</span>
          <svg class="ed-select-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <div class="ed-custom-select-menu" id="ed-font-family-menu" role="listbox">
          ${FONT_FAMILIES.map((font) => `
            <div class="ed-custom-select-option${font === 'Arial' ? ' selected' : ''}" role="option" data-value="${font}" style="font-family:'${font}', sans-serif;">
              <span>${font}</span>
              <span class="ed-font-preview" style="font-family:'${font}', sans-serif;">Ag</span>
            </div>
          `).join('')}
        </div>
      </div>

      <label class="ed-label" style="margin-top:10px;">Size <span id="ed-font-size-val">24px</span></label>
      <input type="range" class="ed-slider" id="ed-font-size" min="8" max="96" value="24" />

      <div class="ed-tool-row" style="margin-top:10px;">
        <button type="button" class="ed-toggle" id="ed-bold" style="flex:1;">Bold</button>
        <button type="button" class="ed-toggle" id="ed-italic" style="flex:1;">Italic</button>
      </div>
    </div>

    <div class="ed-section">
      <div class="ed-section-title">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2"/>
        </svg>
        Shapes
      </div>
      <div class="ed-tool-grid">
        <button type="button" class="ed-tool-btn" data-tool="rect" title="Rectangle">${icon.rect}<span>Rectangle</span></button>
        <button type="button" class="ed-tool-btn" data-tool="ellipse" title="Circle">${icon.ellipse}<span>Circle</span></button>
        <button type="button" class="ed-tool-btn" data-tool="line" title="Line">${icon.line}<span>Line</span></button>
        <button type="button" class="ed-tool-btn" data-tool="arrow" title="Arrow">${icon.arrow}<span>Arrow</span></button>
      </div>
      <label class="ed-label">Width <span id="ed-shape-width-val">3px</span></label>
      <input type="range" class="ed-slider" id="ed-shape-width" min="1" max="24" value="3" />
    </div>

    <div class="ed-section">
      <div class="ed-section-title">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2"/>
          <circle cx="9" cy="10" r="1.5"/>
          <path d="m21 16-5-5-6 6-2-2-5 5"/>
        </svg>
        Image
      </div>
      <button type="button" class="ed-wide-btn" id="ed-add-image" title="Add Image">${icon.image}<span>Add Image</span></button>
      <input type="file" id="ed-image-input" accept="image/png,image/jpeg,image/webp" hidden />
    </div>

    <div class="ed-section">
      <button type="button" class="ed-danger-btn" id="ed-clear" title="Clear All">${icon.clear}<span>Clear All</span></button>
    </div>`;
}

function _buildViewerHTML() {
  return `
    <div class="extractor-topbar editor-grid-topbar">
      <div class="extractor-topbar-row">
        <div class="extractor-topbar-left">
          <button class="extractor-back-btn editor-back-btn" type="button" title="Back to PDF tools" data-clear-tool-files>
            <span aria-hidden="true">&larr;</span>
            <span>Back</span>
          </button>
          <div class="extractor-file-meta">
            <div class="editor-file-pill">
              <svg class="editor-file-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4 1.5h5.5L13 5v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
                <path d="M9.5 1.5V5H13" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
              </svg>
              <span class="extractor-file-name editor-file-name" title="No PDF selected">No PDF selected</span>
            </div>
            <span class="extractor-page-count">0 pages</span>
          </div>
        </div>
        <div class="editor-header-actions">
          <button class="wm-apply-btn ed-save-pdf-btn" type="button" data-editor-save>
            Save PDF
          </button>
        </div>
      </div>
      <div class="editor-search-row">
        <div class="editor-search-wrap">
          <svg class="editor-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.3"/>
            <path d="M11 11L14 14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
          <input class="editor-search-input" type="text" inputmode="numeric" placeholder="Go to page (e.g. 5)..." aria-label="Go to page" />
          <button class="editor-search-btn" type="button" title="Find page">Find</button>
        </div>
      </div>
    </div>
    <div class="extractor-grid editor-page-grid" role="list"></div>

    <div class="ed-page-editor" id="ed-page-editor" aria-hidden="true">
      <div class="wm-topbar ed-topbar">
        <div class="wm-topbar-left">
          <button class="wm-back-btn ed-page-back" type="button" title="Back to pages">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="2"
                stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Back to Pages
          </button>
          <div class="wm-file-meta ed-file-meta">
            <span class="wm-file-name ed-doc-name" id="ed-doc-name" title=""></span>
            <span class="ed-page-badge" id="ed-page-indicator">Page 1 of 1</span>
          </div>
        </div>
        <div class="wm-topbar-actions">
          <div class="ed-page-nav" id="ed-page-nav" hidden>
            <button type="button" class="ed-nav-btn" id="ed-prev-page" title="Previous page" aria-label="Previous page">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              <span>Prev</span>
            </button>
            <span class="ed-nav-count" id="ed-nav-count">1 / 1</span>
            <button type="button" class="ed-nav-btn" id="ed-next-page" title="Next page" aria-label="Next page">
              <span>Next</span>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M6 3l5 5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
          </div>
          <button class="wm-apply-btn ed-apply-btn" type="button" id="ed-apply-btn">
            Apply Changes
          </button>
        </div>
      </div>

      <div class="wm-editor-body ed-editor-body">
        <div class="wm-controls-col ed-toolbar">
          <div class="wm-controls-inner ed-toolbar-inner">
            ${_buildToolbarHTML()}
          </div>
        </div>
        <div class="wm-preview-col ed-canvas-col">
          <div class="ed-canvas-scroll" id="ed-canvas-scroll">
            <div class="ed-canvas-stage" id="ed-canvas-stage">
              <canvas id="ed-overlay-canvas"></canvas>
              <div class="ed-eraser-cursor" id="ed-eraser-cursor" hidden></div>
            </div>

          </div>
        </div>
      </div>
    </div>`;
}

function _getSwapParts(container) {
  let target = container || document.getElementById('explore-section') || document.body;
  let swap = target.querySelector('#pdf-tools-swap');
  let cardView = target.querySelector('#pdf-tools-card-view');

  if (!swap) {
    const explore = document.getElementById('explore-section');
    if (explore) {
      target = explore;
      swap = explore.querySelector('#pdf-tools-swap');
      cardView = explore.querySelector('#pdf-tools-card-view');
    }
  }

  if (!swap) {
    swap = document.createElement('div');
    swap.id = 'pdf-tools-swap';
    swap.className = 'pdf-tools-swap';
    target.appendChild(swap);
  }

  if (!cardView) {
    cardView = swap.querySelector('#pdf-tools-card-view');
    if (!cardView) {
      cardView = document.createElement('div');
      cardView.id = 'pdf-tools-card-view';
      cardView.className = 'pdf-tools-card-view';
      swap.appendChild(cardView);
    }
  }

  let viewer = target.querySelector('#editor-viewer') || swap.querySelector('#editor-viewer');

  if (viewer && viewer.dataset.editorVer !== '7') {
    viewer.remove();
    viewer = null;
  }

  if (!viewer) {
    viewer = document.createElement('div');
    viewer.id = 'editor-viewer';
    viewer.className = 'extractor-viewer editor-viewer';
    viewer.dataset.editorVer = '7';
    viewer.innerHTML = _buildViewerHTML();
    swap.appendChild(viewer);

    viewer.querySelector('.editor-back-btn').addEventListener('click', () => {
      const tool = getActiveTool();
      removeEditorPanel();
      resetZoneContent(document.getElementById('drop-zone'));
      if (tool) {
        import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
          if (_updateDropZoneForTool) _updateDropZoneForTool(tool);
        }).catch(() => {});
      }
      document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    });
    viewer.querySelectorAll('[data-editor-save]').forEach((btn) => {
      btn.addEventListener('click', () => _saveEditedPdf(viewer));
    });

    const searchInput = viewer.querySelector('.editor-search-input');
    const searchBtn = viewer.querySelector('.editor-search-btn');
    const performSearch = (doScroll = true) => {
      const grid = viewer.querySelector('.editor-page-grid');
      const cards = viewer.querySelectorAll('.editor-page-card');
      const value = searchInput?.value.trim() || '';

      if (!value) {
        cards.forEach((card) => card.classList.remove('extractor-card-highlight'));
        return;
      }

      const match = value.match(/\d+/);
      if (!match) {
        cards.forEach((card) => card.classList.remove('extractor-card-highlight'));
        return;
      }

      const targetPage = Number.parseInt(match[0], 10);
      let targetCard = null;
      cards.forEach((card) => {
        const isTarget = Number.parseInt(card.dataset.pageIndex, 10) === targetPage - 1;
        card.classList.toggle('extractor-card-highlight', isTarget);
        if (isTarget) targetCard = card;
      });

      if (targetCard && doScroll) {
        const cardRect = targetCard.getBoundingClientRect();
        const topbar = viewer.querySelector('.editor-grid-topbar');
        const topbarHeight = topbar ? topbar.offsetHeight : 80;
        const mainContent = document.getElementById('main-content') || document.documentElement;
        const mainRect = mainContent.getBoundingClientRect();
        const targetScroll = mainContent.scrollTop + (cardRect.top - mainRect.top) - topbarHeight - 16;
        mainContent.scrollTo({ top: Math.max(0, targetScroll), behavior: 'smooth' });
      } else if (!targetCard && doScroll && cards.length > 0) {
        pushNotification({
          type: 'warning',
          message: 'Page Not Found',
          detail: `Page ${targetPage} is out of range (Total: ${cards.length} pages).`,
        });
      }
    };

    searchInput?.addEventListener('input', () => performSearch());
    searchInput?.addEventListener('change', () => performSearch());
    searchInput?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        performSearch();
      }
    });
    searchBtn?.addEventListener('click', (event) => {
      event.preventDefault();
      performSearch();
    });
    _wirePageEditor(viewer);
  }

  return { swap, cardView, viewer };
}

function _showViewer(container, color, token) {
  const { cardView, viewer } = _getSwapParts(container);
  if (!cardView || !viewer) return Promise.resolve();

  viewer.style.setProperty('--extractor-color', color);
  viewer.style.setProperty('--extractor-bg', `color-mix(in srgb, ${color} 11%, transparent)`);
  viewer.style.setProperty('--extractor-bg-strong', `color-mix(in srgb, ${color} 20%, transparent)`);

  document.body.classList.add('has-extractor-viewer', 'has-editor-viewer');
  cardView.style.opacity = '0';
  cardView.style.transform = 'translateY(8px)';
  return new Promise((resolve) => setTimeout(() => {
    if (token !== _renderToken) {
      resolve();
      return;
    }
    cardView.classList.add('extractor-hidden');
    viewer.classList.add('extractor-viewer--visible');

    const grid = viewer.querySelector('.editor-page-grid');
    if (grid && (!_scrollToStartBtn || _scrollToStartBtn.isDestroyed)) {
      _scrollToStartBtn = new ScrollToStartButton(grid, {
        accentColor: color,
        scrollContainer: document.getElementById('main-content') || document.documentElement,
        rowsBeforeShowing: 3,
        debounceMs: 180,
      });
    } else if (_scrollToStartBtn) {
      _scrollToStartBtn.setAccentColor(color);
      _scrollToStartBtn.resetInitialPosition();
      _scrollToStartBtn.setEnabled(true);
    }

    resolve();
  }, 300));
}

function _closeViewer(container) {
  const { cardView, viewer } = _getSwapParts(container);
  if (!cardView || !viewer) return;

  document.body.classList.remove('has-extractor-viewer', 'has-editor-viewer');
  closePdfPagePreview(true);
  _scrollToStartBtn?.destroy();
  _scrollToStartBtn = null;
  viewer.classList.remove('extractor-viewer--visible', 'editor-viewer--canvas-mode');
  cardView.classList.remove('extractor-hidden');
  requestAnimationFrame(() => {
    cardView.style.opacity = '1';
    cardView.style.transform = 'translateY(0)';
  });
}

function _scrollToViewer(viewer, captureInitialPosition = false) {
  const mainContent = document.getElementById('main-content');
  if (mainContent && viewer) {
    const top = viewer.getBoundingClientRect().top + mainContent.scrollTop - 70;
    const targetScrollTop = Math.max(0, top);
    if (captureInitialPosition && _scrollToStartBtn?.scrollContainer === mainContent) {
      _scrollToStartBtn.setInitialPosition(targetScrollTop);
    }
    mainContent.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
  }
}

function _updateSelection(viewer, pageNumber) {
  viewer.querySelectorAll('.extractor-page-card').forEach((card) => {
    const isSelected = parseInt(card.dataset.pageIndex, 10) + 1 === pageNumber;
    card.classList.toggle('extractor-card-selected', isSelected);
    card.classList.toggle('extractor-card-highlight', isSelected);
  });
}

function _pageByNumber(pageNumber) {
  return _pages.find((page) => page.page_number === pageNumber);
}

function _gridThumbForPage(page) {
  return page.editedDataUri || page.thumbnailDataUri || _thumbnailDataUri(page.thumbnail);
}

function _syncPageEditorHeader(viewer, pageNumber) {
  const docNameEl = viewer.querySelector('#ed-doc-name');
  if (docNameEl) {
    const fileName = _selectedFile?.name || 'document.pdf';
    docNameEl.textContent = fileName;
    docNameEl.title = fileName;
  }
  const indicator = viewer.querySelector('#ed-page-indicator');
  if (indicator) indicator.textContent = `Page ${pageNumber} of ${_pageCount}`;

  const nav = viewer.querySelector('#ed-page-nav');
  const navCount = viewer.querySelector('#ed-nav-count');
  const prevBtn = viewer.querySelector('#ed-prev-page');
  const nextBtn = viewer.querySelector('#ed-next-page');
  if (nav) nav.hidden = _pageCount <= 1;
  if (navCount) navCount.textContent = `${pageNumber} / ${_pageCount}`;
  if (prevBtn) prevBtn.disabled = pageNumber <= 1;
  if (nextBtn) nextBtn.disabled = pageNumber >= _pageCount;
}

function _navigatePageEditor(targetPageNumber, viewer) {
  if (targetPageNumber < 1 || targetPageNumber > _pageCount || targetPageNumber === _selectedPage) return;
  _saveCurrentPageEdit(viewer);
  const stage = viewer.querySelector('#ed-canvas-stage');
  if (stage) stage.classList.add('ed-stage--loading');
  _openPageEditor(targetPageNumber, viewer);
}

async function _openPageEditor(pageNumber, viewer) {
  const page = _pageByNumber(pageNumber);
  if (!page) return;

  _selectedPage = pageNumber;
  _updateSelection(viewer, pageNumber);
  viewer.classList.add('editor-viewer--canvas-mode');
  _scrollToStartBtn?.setEnabled(false);
  viewer.querySelector('#ed-page-editor').setAttribute('aria-hidden', 'false');
  _syncPageEditorHeader(viewer, pageNumber);
  _scrollToViewer(viewer);

  _initCanvasForPage(viewer, page);

  if (!page.baseDataUri) {
    _ensurePageImage(page).then(() => {
      if (_selectedPage === pageNumber && _editorState?.page === page) {
        _initCanvasForPage(viewer, page);
      }
    }).catch((err) => {
      const stage = viewer.querySelector('#ed-canvas-stage');
      if (stage) stage.classList.remove('ed-stage--loading');
      pushNotification({
        type: 'warning',
        message: 'Preview Limited',
        detail: err.message || 'Could not render this page for editing.',
      });
    });
  }
}

function _buildPageCards(viewer, pages) {
  const grid = viewer.querySelector('.editor-page-grid');
  grid.innerHTML = '';
  grid.classList.add('ed-grid--awaiting-pointer');
  grid.addEventListener('pointermove', () => {
    grid.classList.remove('ed-grid--awaiting-pointer');
  }, { once: true });

  pages.forEach((page) => {
    const pageNumber = page.page_number;
    const dataUri = _gridThumbForPage(page);
    const card = document.createElement('div');
    card.className = 'extractor-page-card editor-page-card pdf-page-card';
    card.style.setProperty('--pdf-preview-color', EDITOR_COLOR);
    card.dataset.pageIndex = String(pageNumber - 1);
    card.setAttribute('role', 'listitem');
    card.innerHTML = `
      <div class="extractor-thumb-stage">
        ${dataUri
          ? `<img src="${dataUri}" alt="Page ${pageNumber} preview" draggable="false" />`
          : '<div class="extractor-thumb-skeleton" aria-hidden="true"></div>'}
        <button class="pdf-page-expand" type="button" aria-label="Open page ${pageNumber} preview" title="Open clear page preview">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <path d="M7 3H3v4M13 3h4v4M17 13v4h-4M7 17H3v-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <span class="ed-edited-badge"${page.editedDataUri ? '' : ' hidden'}>Edited</span>
        <div class="extractor-selected-overlay">
          <svg width="22" height="22" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.3"/>
            <path d="M5 8.2l2 2 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
      </div>
      <div class="extractor-page-number">Page ${pageNumber}</div>`;

    card.addEventListener('click', () => _openPageEditor(pageNumber, viewer));
    card.querySelector('.pdf-page-expand').addEventListener('click', async (event) => {
      event.stopPropagation();
      const expandBtn = card.querySelector('.pdf-page-expand');
      // Toggle: if preview is already open for this button, close it
      if (isPreviewOpenFor(expandBtn)) {
        closePdfPagePreview();
        return;
      }
      const source = card.querySelector('.extractor-thumb-stage img, .extractor-thumb-stage canvas');
      if (!source) {
        pushNotification({ type: 'info', message: `Page ${pageNumber} preview is still loading.` });
        return;
      }
      const opened = await openPdfPagePreview({
        source,
        pageNumber,
        color: EDITOR_COLOR,
        opener: expandBtn,
      });
      if (!opened) pushNotification({ type: 'warning', message: `Could not open page ${pageNumber} preview.` });
    });
    grid.appendChild(card);
  });
}

function _buildPlaceholderPages(pageCount, firstThumbnail = null) {
  return Array.from({ length: pageCount }, (_, index) => ({
    page_number: index + 1,
    thumbnail: null,
    thumbnailDataUri: index === 0 ? firstThumbnail : null,
    image: null,
    baseDataUri: null,
    editedDataUri: null,
    overlayDataUri: null,
    hasEdits: false,
    width: 595,
    height: 842,
    history: [],
    redo: [],
  }));
}

function _setCardThumbnail(viewer, page, dataUri) {
  const card = viewer.querySelector(`.editor-page-card[data-page-index="${page.page_number - 1}"]`);
  const stage = card?.querySelector('.extractor-thumb-stage');
  if (!stage || !dataUri) return;

  const skeleton = stage.querySelector('.extractor-thumb-skeleton');
  if (skeleton) skeleton.remove();

  let img = stage.querySelector('img');
  if (!img) {
    img = document.createElement('img');
    img.alt = `Page ${page.page_number} preview`;
    img.draggable = false;
    stage.insertBefore(img, stage.firstChild);
  }
  img.src = dataUri;
}

async function _renderPageToDataUri(pdfPage, scale) {
  const viewport = pdfPage.getViewport({ scale });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await pdfPage.render({ canvasContext: ctx, viewport }).promise;
  return {
    dataUri: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
  };
}

async function _renderPageThumbnail(pageNumber, viewer, token) {
  if (!_pdfDoc || token !== _renderToken) return;
  const pdfPage = await _pdfDoc.getPage(pageNumber);
  if (token !== _renderToken) return;

  const vp1 = pdfPage.getViewport({ scale: 1 });
  const viewport = pdfPage.getViewport({ scale: THUMBNAIL_SCALE });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  await pdfPage.render({ canvasContext: ctx, viewport }).promise;
  if (token !== _renderToken) return;

  const page = _pageByNumber(pageNumber);
  if (page) {
    page.width = vp1.width;
    page.height = vp1.height;
  }

  const card = viewer.querySelector(`.editor-page-card[data-page-index="${pageNumber - 1}"]`);
  const stage = card?.querySelector('.extractor-thumb-stage');
  if (!stage) return;

  const skeleton = stage.querySelector('.extractor-thumb-skeleton');
  if (skeleton) skeleton.remove();

  const existingCanvas = stage.querySelector('canvas');
  if (existingCanvas) existingCanvas.remove();
  const existingImg = stage.querySelector('img');
  if (existingImg) existingImg.remove();

  const overlay = stage.querySelector('.extractor-selected-overlay');
  if (overlay) {
    stage.insertBefore(canvas, overlay);
  } else {
    stage.appendChild(canvas);
  }
}

async function _ensurePageImage(page) {
  if (page.baseDataUri) return page.baseDataUri;
  if (!_pdfDoc && _pdfLoadPromise) await _pdfLoadPromise;
  if (!_pdfDoc) throw new Error('PDF preview is still loading.');

  const pdfPage = await _pdfDoc.getPage(page.page_number);
  const viewport = pdfPage.getViewport({ scale: 1 });
  page.width = viewport.width;
  page.height = viewport.height;
  const scale = Math.min(
    EDIT_PAGE_MAX_WIDTH / Math.max(viewport.width, 1),
    EDIT_PAGE_MAX_HEIGHT / Math.max(viewport.height, 1),
    3  // HD: allow up to 3x for crisp high-resolution output
  );
  const rendered = await _renderPageToDataUri(pdfPage, scale);
  page.baseDataUri = rendered.dataUri;
  page.image = rendered.dataUri;
  return page.baseDataUri;
}

async function _loadPdfJsDocument(file, viewer, token) {
  const pdfjsLib = await _ensurePdfJs();
  const buffer = await file.arrayBuffer();
  const pdfDoc = await pdfjsLib.getDocument({ data: buffer }).promise;
  if (token !== _renderToken) return;

  _pdfDoc = pdfDoc;
  _renderThumbnailsQueue(viewer, token);
}

async function _renderThumbnailsQueue(viewer, token) {
  const pdfDoc = _pdfDoc;
  if (!pdfDoc) return false;
  const numPages = pdfDoc.numPages;

  // Progressive loading: for large PDFs (300+ pages), load first 100 immediately,
  // then continue loading the rest with skeleton placeholders
  const LARGE_PDF_THRESHOLD = 300;
  const INITIAL_LOAD_COUNT = 100;
  const BATCH_SIZE = 1;
  const yieldForThumbnailWork = () => {
    if (typeof requestIdleCallback === 'function') {
      return new Promise((resolve) => requestIdleCallback(resolve));
    }
    return yieldToMain();
  };

  const isLargePdf = numPages >= LARGE_PDF_THRESHOLD;
  const firstPhasePages = isLargePdf ? INITIAL_LOAD_COUNT : numPages;

  // Phase 1: Load initial pages (100 for large PDFs, all for smaller PDFs)
  for (let i = 1; i <= firstPhasePages; i += BATCH_SIZE) {
    if (token !== _renderToken) return false;
    const batch = [];
    for (let p = i; p < i + BATCH_SIZE && p <= firstPhasePages; p += 1) {
      batch.push(
        _renderPageThumbnail(p, viewer, token).catch(() => {
          const card = viewer.querySelector(`.editor-page-card[data-page-index="${p - 1}"]`);
          const stage = card?.querySelector('.extractor-thumb-stage');
          if (stage && !stage.querySelector('canvas, img')) {
            stage.innerHTML = '<span class="extractor-empty-state">Preview failed</span>';
          }
        })
      );
    }
    await Promise.all(batch);
    await yieldForThumbnailWork();
  }

  // Phase 2: For large PDFs, continue loading remaining pages in background
  if (isLargePdf && firstPhasePages < numPages) {
    for (let i = firstPhasePages + 1; i <= numPages; i += BATCH_SIZE) {
      if (token !== _renderToken) return false;
      const batch = [];
      for (let p = i; p < i + BATCH_SIZE && p <= numPages; p += 1) {
        batch.push(
          _renderPageThumbnail(p, viewer, token).catch(() => {
            const card = viewer.querySelector(`.editor-page-card[data-page-index="${p - 1}"]`);
            const stage = card?.querySelector('.extractor-thumb-stage');
            if (stage && !stage.querySelector('canvas, img')) {
              stage.innerHTML = '<span class="extractor-empty-state">Preview failed</span>';
            }
          })
        );
      }
      await Promise.all(batch);
      await yieldForThumbnailWork();
    }
  }

  return token === _renderToken;
}

async function _loadPdfIntoViewer(container, file) {
  const tool = getActiveTool();
  const color = (tool && tool.color) || EDITOR_COLOR;
  const zone = document.getElementById('drop-zone');
  if (!zone) return;

  removeEditorPanel();
  _loadingToolId = tool?.id || null;
  showScanProgress(zone, color, 'Preparing PDF pages…', tool?.id);
  _renderToken += 1;
  const token = _renderToken;

  let info = null;
  try {
    const offlineInfo = await getOfflinePdfInfo(file, 0.5);
    info = {
      page_count: offlineInfo.pageCount || 0,
      thumbnail: offlineInfo.thumbnail,
      pdfDoc: offlineInfo.pdfDoc,
    };
  } catch (offlineErr) {
    _loadingToolId = null;
    showError(zone, `Could not read PDF: ${offlineErr.message}`, tool?.id);
    return;
  }

  if (token !== _renderToken) return;

  _selectedFile = file;
  _pageCount = info.page_count || 0;
  _pages = _buildPlaceholderPages(_pageCount, info.thumbnail);
  _sessionId = null;
  _selectedPage = null;
  _activeContainer = container || document.getElementById('explore-section') || document.body;
  _pdfDoc = info.pdfDoc || null;

  const { viewer: activeViewer } = _getSwapParts(_activeContainer);
  if (!activeViewer) {
    _loadingToolId = null;
    showError(zone, 'Could not open the PDF page grid.', tool?.id);
    return;
  }

  const fileName = activeViewer.querySelector('.extractor-file-name');
  fileName.textContent = file.name;
  fileName.title = file.name;
  activeViewer.querySelector('.extractor-page-count').textContent =
    `${_pageCount} page${_pageCount === 1 ? '' : 's'} ready to edit`;
  
  // Build all page cards with skeleton placeholders
  _buildPageCards(activeViewer, _pages);

  // Show the viewer immediately - don't wait for thumbnails
  const viewerVisible = _showViewer(_activeContainer, color, token);
  await viewerVisible;
  _scrollToViewer(activeViewer, true);
  
  // Clear scan progress and show thumbnail
  resetZoneContent(zone);
  _showPdfThumbnail(zone, file, color, info.thumbnail);
  _loadingToolId = null;

  // Now start progressive thumbnail rendering in background
  _pdfLoadPromise = (_pdfDoc ? Promise.resolve(_pdfDoc) : loadPdfDocument(file))
    .then(async (doc) => {
      if (token !== _renderToken) return false;
      _pdfDoc = doc;
      // For large PDFs (300+), first 100 pages load, then rest load in background
      return _renderThumbnailsQueue(activeViewer, token);
    })
    .catch((err) => {
      if (token === _renderToken) {
        activeViewer.querySelectorAll('.extractor-thumb-skeleton').forEach((skeleton) => {
          const message = document.createElement('span');
          message.className = 'extractor-empty-state';
          message.textContent = 'Preview failed';
          skeleton.replaceWith(message);
        });
        pushNotification({
          type: 'warning',
          message: 'PDF preview is limited',
          detail: err.message || 'Some page previews could not be rendered.',
        });
      }
      return false;
    })
    .finally(() => {
      if (token === _renderToken) _pdfLoadPromise = null;
    });

  // Start rendering in background, don't block
  _pdfLoadPromise.catch(() => {});
}

function _defaultEditorState(viewer) {
  return {
    viewer,
    page: null,
    canvasEl: viewer.querySelector('#ed-overlay-canvas'),
    fabric: null,
    stage: viewer.querySelector('#ed-canvas-stage'),
    scroll: viewer.querySelector('#ed-canvas-scroll'),
    tool: 'pen',
    color: '#000000',
    size: 'medium',
    brushWidth: 3,
    shapeWidth: 3,
    opacity: 1,
    toolSettings: {
      pen: { width: 3, opacity: 100 },
      highlighter: { width: 18, opacity: 40 },
      eraser: { width: 20, opacity: 100 },
    },
    fontFamily: 'Arial',
    fontSize: 24,
    bold: false,
    italic: false,
    zoom: 1,
    startPoint: null,
    activeShape: null,
    suspendHistory: false,
    isErasing: false,
    erasedAny: false,
    eraserPoints: [],
    eraserLivePaths: new Map(),
    panning: false,
    spaceDown: false,
  };
}

function _wirePageEditor(viewer) {
  _editorState = _defaultEditorState(viewer);
  const state = _editorState;
  _ensureFabricCanvas(state);

  viewer.querySelector('.ed-page-back').addEventListener('click', () => _backToGrid(viewer));
  viewer.querySelector('#ed-apply-btn').addEventListener('click', () => {
    _saveCurrentPageEdit(viewer);
    _backToGrid(viewer);
  });
  viewer.querySelector('#ed-prev-page')?.addEventListener('click', () => {
    if (_selectedPage > 1) _navigatePageEditor(_selectedPage - 1, viewer);
  });
  viewer.querySelector('#ed-next-page')?.addEventListener('click', () => {
    if (_selectedPage < _pageCount) _navigatePageEditor(_selectedPage + 1, viewer);
  });

  viewer.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => _setTool(viewer, btn.dataset.tool));
  });

  const brushWidthSlider = viewer.querySelector('#ed-brush-width');
  if (brushWidthSlider) {
    brushWidthSlider.addEventListener('input', () => {
      state.brushWidth = parseInt(brushWidthSlider.value, 10) || 3;
      if (state.toolSettings?.[state.tool]) state.toolSettings[state.tool].width = state.brushWidth;
      const brushVal = viewer.querySelector('#ed-brush-width-val');
      if (brushVal) brushVal.textContent = `${state.brushWidth}px`;
      if (state.tool === 'eraser') _updateEraserCursor(viewer, state.eraserPoints?.[state.eraserPoints.length - 1] || null);
      _configureActiveBrush();
      const active = state.fabric?.getActiveObject();
      if (active && (active.type === 'path' || active.type === 'line') && state.tool !== 'eraser') {
        active.set('strokeWidth', state.brushWidth);
        active.setCoords();
        state.fabric.requestRenderAll();
        _afterFabricChange();
      }
  _configureCanvasMode();
    });
  }

  const shapeWidthSlider = viewer.querySelector('#ed-shape-width');
  if (shapeWidthSlider) {
    shapeWidthSlider.addEventListener('input', () => {
      state.shapeWidth = parseInt(shapeWidthSlider.value, 10) || 3;
      const valLabel = viewer.querySelector('#ed-shape-width-val');
      if (valLabel) valLabel.textContent = `${state.shapeWidth}px`;

      const active = state.fabric?.getActiveObject();
      if (active) {
        if (active.type === 'group' && active.getObjects) {
          active.getObjects().forEach((child) => {
            if (child.type === 'line' || child instanceof Line) child.set('strokeWidth', state.shapeWidth);
          });
        } else if (active.stroke) {
          active.set('strokeWidth', state.shapeWidth);
        }
        state.fabric.requestRenderAll();
        _afterFabricChange();
      }
    });
  }

  const opacity = viewer.querySelector('#ed-opacity');
  if (opacity) {
    opacity.addEventListener('input', () => {
      if (state.tool === 'eraser') return;
      const pct = parseInt(opacity.value, 10) || 100;
      state.opacity = pct / 100;
      if (state.toolSettings?.[state.tool]) state.toolSettings[state.tool].opacity = pct;
      viewer.querySelector('#ed-opacity-val').textContent = `${pct}%`;
      _configureActiveBrush();
      const active = state.fabric?.getActiveObject();
      if (active) {
        _applyOpacityToObject(active, state.opacity);
        state.fabric.requestRenderAll();
        _afterFabricChange();
      }
    });
  }

  const fontTrigger = viewer.querySelector('#ed-font-family-trigger');
  const fontMenu = viewer.querySelector('#ed-font-family-menu');
  const fontLabel = viewer.querySelector('#ed-font-family-label');

  if (fontTrigger && fontMenu) {
    fontTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = fontMenu.classList.contains('open');
      fontMenu.classList.toggle('open', !isOpen);
      fontTrigger.setAttribute('aria-expanded', !isOpen);
    });

    fontMenu.querySelectorAll('.ed-custom-select-option').forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = opt.dataset.value;
        state.fontFamily = val;
        if (fontLabel) fontLabel.textContent = val;
        fontMenu.querySelectorAll('.ed-custom-select-option').forEach((o) => o.classList.remove('selected'));
        opt.classList.add('selected');
        fontMenu.classList.remove('open');
        fontTrigger.setAttribute('aria-expanded', 'false');

        const active = state.fabric?.getActiveObject();
        if (active && _isTextObject(active)) {
          active.set('fontFamily', state.fontFamily);
          state.fabric.requestRenderAll();
          _afterFabricChange();
        }
      });
    });

    document.addEventListener('click', (e) => {
      if (!viewer.querySelector('#ed-font-family-select')?.contains(e.target)) {
        fontMenu.classList.remove('open');
        fontTrigger.setAttribute('aria-expanded', 'false');
      }
    });
  }

  const fontSizeSlider = viewer.querySelector('#ed-font-size');
  if (fontSizeSlider) {
    fontSizeSlider.addEventListener('input', () => {
      state.fontSize = parseInt(fontSizeSlider.value, 10) || 32;
      const fontVal = viewer.querySelector('#ed-font-size-val');
      if (fontVal) fontVal.textContent = `${state.fontSize}px`;
      const active = state.fabric?.getActiveObject();
      if (active && _isTextObject(active)) {
        active.set('fontSize', state.fontSize);
        active.initDimensions?.();
        active.setCoords();
        state.fabric.requestRenderAll();
        _afterFabricChange();
      }
    });
  }
  viewer.querySelector('#ed-bold').addEventListener('click', (e) => {
    state.bold = !state.bold;
    e.currentTarget.classList.toggle('active', state.bold);
    const active = state.fabric?.getActiveObject();
    if (active && _isTextObject(active)) {
      active.set('fontWeight', state.bold ? '700' : '400');
      state.fabric.requestRenderAll();
      _afterFabricChange();
    }
  });
  viewer.querySelector('#ed-italic').addEventListener('click', (e) => {
    state.italic = !state.italic;
    e.currentTarget.classList.toggle('active', state.italic);
    const active = state.fabric?.getActiveObject();
    if (active && _isTextObject(active)) {
      active.set('fontStyle', state.italic ? 'italic' : 'normal');
      state.fabric.requestRenderAll();
      _afterFabricChange();
    }
  });

  viewer.querySelectorAll('.ed-swatch').forEach((swatch) => {
    swatch.addEventListener('click', () => _setColor(viewer, swatch.dataset.color));
  });

  const colorPicker = viewer.querySelector('#ed-color-picker');
  if (colorPicker) {
    const trigger = colorPicker.querySelector('#ed-color-trigger');
    const popover = colorPicker.querySelector('#ed-color-popover');
    const wheel = colorPicker.querySelector('#ed-color-wheel');
    const bright = colorPicker.querySelector('#ed-color-brightness');
    let dragging = false;

    const closePopover = () => {
      popover.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
    };

    const pickFromEvent = (event) => {
      const rect = wheel.getBoundingClientRect();
      const radius = rect.width / 2;
      if (!radius) return;
      const dx = event.clientX - (rect.left + radius);
      const dy = event.clientY - (rect.top + radius);
      const dist = Math.min(radius, Math.hypot(dx, dy));
      let h = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (h < 0) h += 360;
      const s = dist / radius;
      const v = (parseInt(bright.value, 10) || 0) / 100;
      _applyPickerColor(viewer, h, s, v);
    };

    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      const willOpen = popover.hidden;
      popover.hidden = !willOpen;
      trigger.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) requestAnimationFrame(() => _syncColorPicker(viewer, state.color));
    });

    popover.addEventListener('click', (event) => event.stopPropagation());

    wheel.addEventListener('pointerdown', (event) => {
      dragging = true;
      wheel.setPointerCapture(event.pointerId);
      pickFromEvent(event);
    });
    wheel.addEventListener('pointermove', (event) => {
      if (dragging) pickFromEvent(event);
    });
    const stopDrag = (event) => {
      if (!dragging) return;
      dragging = false;
      if (wheel.hasPointerCapture(event.pointerId)) wheel.releasePointerCapture(event.pointerId);
    };
    wheel.addEventListener('pointerup', stopDrag);
    wheel.addEventListener('pointercancel', stopDrag);

    bright.addEventListener('input', () => {
      const h = parseFloat(colorPicker.dataset.h) || 0;
      const s = parseFloat(colorPicker.dataset.s) || 0;
      const v = (parseInt(bright.value, 10) || 0) / 100;
      _applyPickerColor(viewer, h, s, v);
    });

    document.addEventListener('click', (event) => {
      if (!colorPicker.contains(event.target)) closePopover();
    });
  }

  viewer.querySelector('#ed-add-image').addEventListener('click', () => {
    viewer.querySelector('#ed-image-input').click();
  });
  viewer.querySelector('#ed-image-input').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) _insertImage(file);
  });

  // Delete Selected toolbar button
  const deleteSelectedBtn = viewer.querySelector('#ed-delete-selected');
  if (deleteSelectedBtn) {
    deleteSelectedBtn.addEventListener('click', () => _deleteSelectedObject(viewer));
  }
  // Floating delete badge click (same action)
  const floatDeleteBtn = viewer.querySelector('#ed-float-delete');
  if (floatDeleteBtn) {
    floatDeleteBtn.addEventListener('click', () => _deleteSelectedObject(viewer));
  }

  viewer.querySelector('#ed-clear').addEventListener('click', async () => {
    if (!state.page) return;
    const ok = await showConfirmModal({
      title: 'Clear Page Edits',
      message: 'Clear all edits on this page?',
      detail: 'All annotations, text, and drawings added to this page will be removed.',
      confirmLabel: 'Clear Page',
      accentColor: EDITOR_COLOR,
    });
    if (!ok) return;
    _clearFabricObjects();
    _saveCurrentPageEdit(viewer);
  });

  state.fabric.on('selection:created', (opt) => _onObjectSelected(viewer, opt));
  state.fabric.on('selection:updated', (opt) => _onObjectSelected(viewer, opt));
  state.fabric.on('selection:cleared', () => _onSelectionCleared(viewer));
  state.fabric.on('mouse:down:before', (opt) => {
    if (state.spaceDown || state.tool === 'eraser') return;
    if (state.fabric.getActiveObject()) return;
    const hit = _findObjectAtPoint(opt?.e);
    if (hit && _isFabricImageObject(hit)) {
      state.fabric.setActiveObject(hit);
      _configureCanvasMode();
      state.fabric.requestRenderAll();
    }
  });
  state.fabric.on('mouse:down', _fabricPointerDown);
  state.fabric.on('mouse:move', _fabricPointerMove);
  state.fabric.on('mouse:up', _fabricPointerUp);
  state.fabric.on('mouse:out', () => _hideEraserCursor(viewer));
  state.stage?.addEventListener('mouseleave', () => _hideEraserCursor(viewer));
  state.fabric.on('path:created', (opt) => {
    const created = opt?.path;
    if (created) {
      created.set({
        selectable: false,
        evented: false,
      });
    }
    _afterFabricChange();
  });
  state.fabric.on('object:modified', () => _afterFabricChange());
  state.fabric.on('object:removed', () => _afterFabricChange());
  state.fabric.on('text:changed', () => _afterFabricChange());
  (state.stage || state.canvasEl).addEventListener('wheel', _handleWheel, { passive: false });
  window.addEventListener('mouseup', (evt) => {
    if (state.activeShape || state.isDrawingText || state.activeHighlight || state.isErasing || state.panning) {
      _fabricPointerUp({ e: evt });
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      state.spaceDown = true;
      state.scroll.classList.add('ed-panning-ready');
      _hideEraserCursor(viewer);
    }
    // Delete / Backspace: remove selected fabric object (skip if text is being edited)
    if ((e.key === 'Delete' || e.key === 'Backspace') && !_isTypingInText()) {
      e.preventDefault();
      _deleteSelectedObject(viewer);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      _undo();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      _redo();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      state.spaceDown = false;
      state.panning = false;
      state.scroll.classList.remove('ed-panning-ready', 'ed-panning');
    }
  });
}

function _baseName(name) {
  return String(name || 'document')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim() || 'document';
}

function _fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Could not read PDF file.'));
    reader.readAsDataURL(file);
  });
}

function _dataUriToBlob(dataUri, type = 'application/pdf') {
  const raw = String(dataUri || '');
  const b64 = raw.includes(',') ? raw.split(',', 2)[1] : raw;
  const bytes = atob(b64);
  const uint8 = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) uint8[i] = bytes.charCodeAt(i);
  return new Blob([uint8], { type });
}

function _editedPagesPayload() {
  return _pages
    .filter((page) => page.hasEdits && page.editedDataUri)
    .map((page) => ({
      page_number: page.page_number,
      image: page.editedDataUri,
    }));
}

function _resetAfterEditorSave() {
  removeEditorPanel();
  clearBgJob();
  const activeTool = getActiveTool();
  if (activeTool) {
    import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
      if (_updateDropZoneForTool) _updateDropZoneForTool(activeTool);
    }).catch(() => {});
  }
}

async function _saveEditedPdf(viewer) {
  if (!_selectedFile || !_pageCount) return;
  if (viewer.classList.contains('editor-viewer--canvas-mode') && _pageHasCanvasEdits()) {
    _saveCurrentPageEdit(viewer);
  }

  const edits = _editedPagesPayload();
  if (!edits.length) {
    pushNotification({
      type: 'warning',
      message: 'No edits to save',
      detail: 'Edit at least one page before saving the PDF.',
    });
    return;
  }

  const tool = getActiveTool();
  const color = (tool && tool.color) || EDITOR_COLOR;
  const zone = document.getElementById('drop-zone');
  const outName = `edited_${_baseName(_selectedFile.name)}.pdf`;

  if (_activeContainer) _closeViewer(_activeContainer);
  const mainContent = document.getElementById('main-content');
  if (mainContent) mainContent.scrollTo({ top: 0, behavior: 'smooth' });

  if (zone) {
    resetZoneContent(zone);
    showProgress(zone, 15, color, 'Saving PDF...', tool?.id);
  }
  setBgJob({ jobId: null, tool, filename: outName, progress: 15, state: 'running', sse: null });
  syncBgJobBar();

  try {
    const file = await _fileToBase64(_selectedFile);
    if (zone) updateProgress(zone, 45, color, tool.id);
    const bgMid = getBgJob();
    if (bgMid) {
      bgMid.progress = 45;
      syncBgJobBar();
    }

    const res = await fetch(`${BACKEND}/api/pdf/editor/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file, edits, filename: outName }),
    });
    const json = await res.json();
    if (!res.ok) {
      const detail = json.detail;
      throw new Error(typeof detail === 'string' ? detail : `Server error ${res.status}`);
    }
    const output = json.file || json.output || json.pdf || json.data;
    if (!output) throw new Error('Backend did not return an edited PDF.');

    const blob = _dataUriToBlob(output, 'application/pdf');

    if (zone) updateProgress(zone, 100, color, tool.id);
    const bgDone = getBgJob();
    if (bgDone) {
      bgDone.progress = 100;
      bgDone.state = 'done';
      bgDone.filename = outName;
      bgDone.blob = blob;
      setBgJob({ ...bgDone, blob });
      syncBgJobBar();
    }

    if (zone && getActiveTool()?.id === 'editor') {
      setTimeout(() => showDownloadBlobCard(zone, blob, outName, color, _resetAfterEditorSave, tool?.id), 200);
    }


  } catch (err) {
    if (zone) showError(zone, err.message || 'Unable to save edited PDF.', tool?.id);
    clearBgJob();
  }
}

function _setTool(viewer, tool) {
  if (!_editorState) return;
  const state = _editorState;
  state.tool = tool;
  viewer.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
  viewer.querySelector('#ed-canvas-stage').classList.toggle('ed-stage--draw-active', _isDrawTool(tool));

  const cfg = TOOL_DEFAULTS[tool];
  if (cfg) {
    const saved = state.toolSettings?.[tool] || { width: cfg.width, opacity: cfg.opacity };
    state.brushWidth = saved.width;
    const wSlider = viewer.querySelector('#ed-brush-width');
    const wVal = viewer.querySelector('#ed-brush-width-val');
    if (wSlider) {
      wSlider.min = String(cfg.minW);
      wSlider.max = String(cfg.maxW);
      wSlider.value = String(saved.width);
    }
    if (wVal) wVal.textContent = `${saved.width}px`;

    if (tool !== 'eraser') {
      state.opacity = saved.opacity / 100;
      const oSlider = viewer.querySelector('#ed-opacity');
      const oVal = viewer.querySelector('#ed-opacity-val');
      if (oSlider) {
        oSlider.min = String(cfg.minO);
        oSlider.max = String(cfg.maxO);
        oSlider.value = String(saved.opacity);
      }
      if (oVal) oVal.textContent = `${saved.opacity}%`;
    }
  }

  const opacityGroup = viewer.querySelector('#ed-opacity-group');
  const opacitySlider = viewer.querySelector('#ed-opacity');
  const isEraser = tool === 'eraser';
  if (opacityGroup) opacityGroup.classList.toggle('is-disabled', isEraser);
  if (opacitySlider) opacitySlider.disabled = isEraser;
  if (tool !== 'eraser') _hideEraserCursor(viewer);
  _configureCanvasMode();
}

function _hsvToHex(h, s, v) {
  h = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  const to = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`.toUpperCase();
}

function _hexToHsv(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!match) return { h: 0, s: 0, v: 0 };
  const int = parseInt(match[1], 16);
  const r = ((int >> 16) & 255) / 255;
  const g = ((int >> 8) & 255) / 255;
  const b = (int & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function _syncPickerUI(viewer, h, s, v, color) {
  const picker = viewer.querySelector('#ed-color-picker');
  if (!picker) return;
  picker.dataset.h = String(h);
  picker.dataset.s = String(s);
  picker.dataset.v = String(v);

  const wheel = picker.querySelector('#ed-color-wheel');
  const handle = picker.querySelector('#ed-color-wheel-handle');
  const shade = picker.querySelector('#ed-color-wheel-shade');
  const bright = picker.querySelector('#ed-color-brightness');

  if (wheel && handle) {
    const radius = (wheel.clientWidth || 180) / 2;
    const rad = (h * Math.PI) / 180;
    const dist = radius * s;
    handle.style.left = `${radius + Math.cos(rad) * dist}px`;
    handle.style.top = `${radius + Math.sin(rad) * dist}px`;
    handle.style.background = color;
  }
  if (shade) shade.style.opacity = String(1 - v);
  if (bright) {
    bright.value = String(Math.round(v * 100));
    bright.style.background = `linear-gradient(to right, #000000, ${_hsvToHex(h, 1, 1)})`;
  }
}

function _syncColorPicker(viewer, color) {
  const { h, s, v } = _hexToHsv(color);
  _syncPickerUI(viewer, h, s, v, color);
}

function _applyColorState(viewer, color) {
  if (!_editorState) return;
  _editorState.color = color;
  const preview = viewer.querySelector('#ed-current-color');
  if (preview) preview.style.background = color;
  viewer.querySelectorAll('.ed-swatch').forEach((swatch) => {
    swatch.classList.toggle('active', swatch.dataset.color.toLowerCase() === color.toLowerCase());
  });
  _configureActiveBrush();
  _configureCanvasMode();

  const active = _editorState.fabric?.getActiveObject();
  if (active) {
    _applyColorToObject(active, color);
    _editorState.fabric.requestRenderAll();
    _afterFabricChange();
  }
}

function _applyPickerColor(viewer, h, s, v) {
  const color = _hsvToHex(h, s, v);
  _applyColorState(viewer, color);
  _syncPickerUI(viewer, h, s, v, color);
}

function _setColor(viewer, color) {
  _applyColorState(viewer, color);
  _syncColorPicker(viewer, color);
}

function _initCanvasForPage(viewer, page) {
  const state = _editorState || _defaultEditorState(viewer);
  _editorState = state;
  _ensureFabricCanvas(state);
  state.page = page;
  const token = ++_pageInitToken;

  const previewSrc = page.baseDataUri || page.thumbnailDataUri || _thumbnailDataUri(page.thumbnail) || '';
  state.stage.classList.add('ed-stage--loading');

  state.fabric.discardActiveObject();
  if (state.fabric.contextTop) state.fabric.clearContext(state.fabric.contextTop);
  state.fabric.backgroundImage = null;

  const width = Math.max(1, parseInt(page.width || 595, 10));
  const height = Math.max(1, parseInt(page.height || 842, 10));
  state.zoom = _fitZoomForPage(width, height, state.scroll);
  _applyZoom();
  _configureCanvasMode();

  Promise.all([
    _setFabricBackground(previewSrc, width, height, token),
    _loadFabricObjects(page.fabricObjects || [], token).then(() => {
      if (token !== _pageInitToken) return;
      if (!page.history || page.history.length === 0) {
        page.history = [_currentFabricSnapshot()];
      }
    }),
  ]).then(() => {
    if (token !== _pageInitToken) return;
    if (_editorState?.page === page && previewSrc) {
      state.stage.classList.remove('ed-stage--loading');
    }
    state.fabric?.renderAll();
  });

  page.redo = page.redo || [];
  requestAnimationFrame(() => {
    if (token !== _pageInitToken) return;
    state.scroll.scrollTop = 0;
    state.scroll.scrollLeft = 0;
  });
}

function _fitZoomForPage(width, height, scrollEl) {
  const availableWidth = Math.max(300, (scrollEl?.clientWidth || 900) - 48);
  const availableHeight = Math.max(300, (scrollEl?.clientHeight || 760) - 48);
  const fit = Math.min(availableWidth / width, availableHeight / height);
  return parseFloat(Math.max(0.2, Math.min(fit, 2.5)).toFixed(2));
}

function _applyZoom() {
  const state = _editorState;
  if (!state || !state.page) return;
  const width = Math.max(1, parseInt(state.page.width || 595, 10));
  const height = Math.max(1, parseInt(state.page.height || 842, 10));
  const stageW = Math.round(width * state.zoom);
  const stageH = Math.round(height * state.zoom);
  state.stage.style.width = `${stageW}px`;
  state.stage.style.height = `${stageH}px`;
  state.fabric?.setZoom(state.zoom);
  state.fabric?.setDimensions({
    width: stageW,
    height: stageH,
  });
  if (state.fabric?.contextTop) state.fabric.clearContext(state.fabric.contextTop);
  state.fabric?.calcOffset();
  state.fabric?.requestRenderAll();
}

function _ensureFabricCanvas(state) {
  if (state.fabric) return state.fabric;

  state.fabric = new FabricCanvas(state.canvasEl, {
    preserveObjectStacking: true,
    selection: true,
    targetFindTolerance: 8,
    fireRightClick: false,
    stopContextMenu: true,
  });
  // Always clear the entire physical canvas buffer regardless of any leftover ctx transform.
  state.fabric.clearContext = function (ctx) {
    if (!ctx || !ctx.canvas) return;
    const dpr = typeof this.getRetinaScaling === 'function' ? (this.getRetinaScaling() || 1) : 1;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
    if (ctx === this.contextContainer || ctx === this.contextTop) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  };
  state.fabric.freeDrawingBrush = new PencilBrush(state.fabric);
  _configureActiveBrush();
  _configureCanvasMode();
  return state.fabric;
}

function _onObjectSelected(viewer, opt) {
  const state = _editorState;
  if (!state) return;
  const obj = opt?.selected?.[0] || state.fabric?.getActiveObject();
  if (!obj) return;

  _applyRotateControl(obj);

  // Enable toolbar delete button
  const delBtn = viewer.querySelector('#ed-delete-selected');
  if (delBtn) delBtn.disabled = false;

  _configureCanvasMode();
  if (_isTextObject(obj)) {
    if (obj.fontFamily) {
      state.fontFamily = obj.fontFamily;
      const fontLabel = viewer.querySelector('#ed-font-family-label');
      if (fontLabel) fontLabel.textContent = obj.fontFamily;
      viewer.querySelectorAll('#ed-font-family-menu .ed-custom-select-option').forEach((opt) => {
        opt.classList.toggle('selected', opt.dataset.value === obj.fontFamily);
      });
    }
    if (obj.fontSize) {
      state.fontSize = obj.fontSize;
      const fsInput = viewer.querySelector('#ed-font-size');
      const fsVal = viewer.querySelector('#ed-font-size-val');
      if (fsInput) fsInput.value = obj.fontSize;
      if (fsVal) fsVal.textContent = `${obj.fontSize}px`;
    }
    const isBold = obj.fontWeight === '700' || obj.fontWeight === 'bold';
    state.bold = isBold;
    viewer.querySelector('#ed-bold')?.classList.toggle('active', isBold);
    const isItalic = obj.fontStyle === 'italic';
    state.italic = isItalic;
    viewer.querySelector('#ed-italic')?.classList.toggle('active', isItalic);
  }
  if (!_isTextObject(obj) && obj.strokeWidth) {
    const sw = Math.round(obj.strokeWidth);
    state.shapeWidth = sw;
    const swSlider = viewer.querySelector('#ed-shape-width');
    const swVal = viewer.querySelector('#ed-shape-width-val');
    if (swSlider) swSlider.value = String(sw);
    if (swVal) swVal.textContent = `${sw}px`;
  }
  state.fabric.requestRenderAll();
}

function _onSelectionCleared(viewer) {
  const delBtn = viewer.querySelector('#ed-delete-selected');
  if (delBtn) delBtn.disabled = true;
  _configureCanvasMode();
}

function _deleteSelectedObject(viewer) {
  const state = _editorState;
  if (!state?.fabric || !state.page) return;
  const active = state.fabric.getActiveObject();
  if (!active) return;
  // Handle multi-object selection
  if (active.type === 'activeSelection' && active.getObjects) {
    const objs = active.getObjects();
    state.fabric.discardActiveObject();
    objs.forEach((obj) => state.fabric.remove(obj));
  } else {
    state.fabric.remove(active);
    state.fabric.discardActiveObject();
  }
  state.fabric.requestRenderAll();
  _afterFabricChange();
  _onSelectionCleared(viewer);
}

/** Returns true when the user is currently typing inside a Fabric text object (prevents accidental deletes). */
function _isTypingInText() {
  const state = _editorState;
  if (!state?.fabric) return false;
  const active = state.fabric.getActiveObject();
  return !!active && _isTextObject(active) && !!active.isEditing;
}

/** Positions the floating delete badge above the selected object's bounding box on the canvas stage. */
function _positionFloatDelete(viewer, obj) {
  const state = _editorState;
  const floatDel = viewer.querySelector('#ed-float-delete');
  if (!floatDel || !state?.fabric || !obj) return;
  // getBoundingRect returns coords in canvas (display) pixel space
  const bounds = obj.getBoundingRect();
  const zoom = state.zoom || 1;
  // Center badge horizontally over object, ~40px above top edge
  const badgeLeft = Math.max(0, bounds.left + bounds.width / 2 - 36);
  const badgeTop = Math.max(0, bounds.top - 44);
  floatDel.style.left = `${badgeLeft}px`;
  floatDel.style.top = `${badgeTop}px`;
  floatDel.hidden = false;
}

function _fabricPointerDown(opt) {
  const state = _editorState;
  if (!state || !state.page) return;
  const evt = opt.e;

  if (state.spaceDown) {
    state.panning = true;
    state.panStart = { x: evt.clientX, y: evt.clientY, left: state.scroll.scrollLeft, top: state.scroll.scrollTop };
    state.scroll.classList.add('ed-panning');
    evt.preventDefault();
    return;
  }

  const p = state.fabric.getScenePoint(evt);
  if (state.tool !== 'eraser' && opt.target && _isFabricImageObject(opt.target)) {
    if (state.fabric.getActiveObject() !== opt.target) {
      state.fabric.setActiveObject(opt.target);
      _configureCanvasMode();
      state.fabric.requestRenderAll();
    }
    return;
  }
  if (state.tool !== 'eraser' && state.fabric.getActiveObject() && opt.target) {
    return;
  }
  if (state.tool === 'pen') {
    return;
  }
  if (state.tool === 'eraser') {
    state.isErasing = true;
    state.erasedAny = false;
    state.eraserPoints = [p];
    state.eraserLivePaths = new Map();
    _updateEraserCursor(state.viewer, p);
    _applyEraserStrokeToObjects();
    evt.preventDefault();
    return;
  }
  if (state.tool === 'highlighter') {
    state.startPoint = p;
    state.currentPoint = p;
    state.hasDragged = false;
    state.activeHighlight = new Line([p.x, p.y, p.x, p.y], {
      originX: 'left',
      originY: 'top',
      isHighlightStroke: true,
      padding: 6,
      stroke: _hexToRgba(state.color, state.opacity),
      strokeWidth: _brushWidth(),
      strokeLineCap: 'round',
      strokeUniform: true,
      selectable: false,
      evented: false,
      objectCaching: false,
    });
    state.fabric.add(state.activeHighlight);
    state.fabric.requestRenderAll();
    evt.preventDefault();
    return;
  }

  if (state.tool === 'text') {
    state.startPoint = p;
    state.currentPoint = p;
    state.hasDragged = false;
    state.isDrawingText = true;
    state.activeTextFrame = new Rect({
      originX: 'left',
      originY: 'top',
      left: p.x,
      top: p.y,
      width: 1,
      height: 1,
      fill: 'rgba(0, 229, 192, 0.08)',
      stroke: EDITOR_COLOR,
      strokeWidth: 1.5,
      strokeDashArray: [4, 4],
      strokeUniform: true,
      selectable: false,
      evented: false,
    });
    state.fabric.add(state.activeTextFrame);
    state.fabric.requestRenderAll();
    evt.preventDefault();
    return;
  }

  if (!_isShapeTool(state.tool)) return;
  state.startPoint = p;
  state.currentPoint = p;
  state.hasDragged = false;
  state.activeShape = _createShapeObject(p, p, state.tool);
  state.fabric.add(state.activeShape);
  evt.preventDefault();
}

function _fabricPointerMove(opt) {
  const state = _editorState;
  if (!state || !state.page) return;
  const evt = opt.e;

  if (state.panning && state.panStart) {
    state.scroll.scrollLeft = state.panStart.left - (evt.clientX - state.panStart.x);
    state.scroll.scrollTop = state.panStart.top - (evt.clientY - state.panStart.y);
    evt.preventDefault();
    return;
  }

  if (state.tool === 'eraser') {
    const current = state.fabric.getScenePoint(evt);
    _updateEraserCursor(state.viewer, current);
    if (state.isErasing) {
      const pts = state.eraserPoints;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(current.x - last.x, current.y - last.y) >= 1.5) {
        pts.push(current);
        _applyEraserStrokeToObjects();
      }
      evt.preventDefault();
    }
    return;
  }

  if (state.activeHighlight && state.startPoint) {
    const raw = state.fabric.getScenePoint(evt);
    const end = _straightenHighlightPoint(state.startPoint, raw);
    state.currentPoint = end;
    if (Math.hypot(end.x - state.startPoint.x, end.y - state.startPoint.y) >= 4) {
      state.hasDragged = true;
    }
    state.activeHighlight.set({ x1: state.startPoint.x, y1: state.startPoint.y, x2: end.x, y2: end.y });
    state.fabric.requestRenderAll();
    evt.preventDefault();
    return;
  }

  if (state.isDrawingText && state.activeTextFrame && state.startPoint) {
    const current = state.fabric.getScenePoint(evt);
    state.currentPoint = current;
    const dist = Math.hypot(current.x - state.startPoint.x, current.y - state.startPoint.y);
    if (dist >= 6) {
      state.hasDragged = true;
    }
    state.activeTextFrame.set({
      left: Math.min(state.startPoint.x, current.x),
      top: Math.min(state.startPoint.y, current.y),
      width: Math.max(1, Math.abs(current.x - state.startPoint.x)),
      height: Math.max(1, Math.abs(current.y - state.startPoint.y)),
    });
    state.fabric.requestRenderAll();
    evt.preventDefault();
    return;
  }

  if (!state.activeShape || !state.startPoint) return;
  const rawCurrent = state.fabric.getScenePoint(evt);
  const current = _constrainShapePoint(state.startPoint, rawCurrent, state.tool, evt.shiftKey);
  state.currentPoint = current;
  const dist = Math.hypot(current.x - state.startPoint.x, current.y - state.startPoint.y);
  if (dist >= 6) {
    state.hasDragged = true;
  }
  const nextShape = _updateShapeObject(state.activeShape, state.startPoint, current, state.tool);
  if (nextShape) state.activeShape = nextShape;
  state.fabric.requestRenderAll();
}

function _fabricPointerUp(opt) {
  const state = _editorState;
  if (!state) return;

  if (state.isErasing) {
    state.isErasing = false;
    state.eraserPoints = [];
    state.eraserLivePaths?.clear();
    if (state.erasedAny) {
      state.erasedAny = false;
      _afterFabricChange();
    }
    return;
  }

  if (state.activeHighlight) {
    const dist = state.startPoint && state.currentPoint
      ? Math.hypot(state.currentPoint.x - state.startPoint.x, state.currentPoint.y - state.startPoint.y)
      : 0;
    if (!state.hasDragged || dist < 4) {
      state.fabric.remove(state.activeHighlight);
      if (opt?.e) {
        const hit = _findObjectAtPoint(opt.e);
        if (hit) {
          state.fabric.setActiveObject(hit);
          _configureCanvasMode();
        }
      }
      state.fabric.requestRenderAll();
    } else {
      state.activeHighlight.setCoords();
      state.fabric.requestRenderAll();
      _afterFabricChange();
    }
    state.activeHighlight = null;
    state.startPoint = null;
    state.currentPoint = null;
    state.hasDragged = false;
    return;
  }

  if (state.isDrawingText) {
    if (state.activeTextFrame) {
      state.fabric.remove(state.activeTextFrame);
      state.activeTextFrame = null;
    }
    const a = state.startPoint || { x: 50, y: 50 };
    const b = state.currentPoint || a;
    const left = Math.min(a.x, b.x);
    const top = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x);
    const h = Math.abs(b.y - a.y);

    if (!state.hasDragged || w < 14 || h < 14) {
      if (opt?.e) {
        const hit = _findObjectAtPoint(opt.e);
        if (hit) {
          state.fabric.setActiveObject(hit);
          _configureCanvasMode();
        }
      }
      state.fabric.requestRenderAll();
    } else {
      const text = new Textbox('Type text here', {
        originX: 'left',
        originY: 'top',
        left: left,
        top: top,
        width: Math.max(80, w),
        fill: _hexToRgba(state.color, state.opacity),
        fontSize: state.fontSize || 24,
        fontFamily: state.fontFamily || 'Arial',
        fontWeight: state.bold ? '700' : '400',
        fontStyle: state.italic ? 'italic' : 'normal',
        padding: 6,
        cornerColor: EDITOR_COLOR,
        borderColor: EDITOR_COLOR,
        cornerStyle: 'circle',
        cornerSize: 11,
        touchCornerSize: 24,
        transparentCorners: false,
        hasRotatingPoint: true,
        editable: true,
      });
      _applyRotateControl(text);
      state.fabric.add(text);
      state.fabric.setActiveObject(text);
      _configureCanvasMode();
      state.fabric.requestRenderAll();

      setTimeout(() => {
        if (text.canvas !== state.fabric || !state.fabric.getObjects().includes(text)) return;
        text.enterEditing();
        text.selectAll();
        state.fabric.requestRenderAll();
      }, 50);

      _afterFabricChange();
    }

    state.isDrawingText = false;
    state.startPoint = null;
    state.currentPoint = null;
    state.hasDragged = false;
    return;
  }

  if (state.activeShape) {
    const dist = state.startPoint && state.currentPoint
      ? Math.hypot(state.currentPoint.x - state.startPoint.x, state.currentPoint.y - state.startPoint.y)
      : 0;

    if (!state.hasDragged || dist < 6) {
      state.fabric.remove(state.activeShape);
      state.fabric.discardActiveObject();
      if (opt && opt.e) {
        const hit = _findObjectAtPoint(opt.e);
        if (hit) {
          state.fabric.setActiveObject(hit);
          _configureCanvasMode();
        }
      }
      state.fabric.requestRenderAll();
    } else {
      const shape = state.activeShape;
      shape.set({
        selectable: true,
        evented: true,
        padding: 6,
        cornerColor: EDITOR_COLOR,
        borderColor: EDITOR_COLOR,
        cornerStyle: 'circle',
        transparentCorners: false,
      });
      _applyRotateControl(shape);
      shape.setCoords();
      state.fabric.setActiveObject(shape);
      _configureCanvasMode();
      state.fabric.requestRenderAll();
      _afterFabricChange();
    }
    state.activeShape = null;
    state.startPoint = null;
    state.currentPoint = null;
    state.hasDragged = false;
  }

  state.panning = false;
  state.scroll?.classList.remove('ed-panning');
}

function _isSelectableAnnotation(obj) {
  if (!obj) return false;
  if (obj.type === 'path' || obj.isHighlightStroke) return false;
  return true;
}

function _findObjectAtPoint(domEvent) {
  const state = _editorState;
  if (!state?.fabric || !domEvent) return null;
  const objs = state.fabric.getObjects();
  const prev = objs.map((o) => [o.selectable, o.evented]);
  objs.forEach((o) => {
    const canSelect = _isSelectableAnnotation(o);
    o.selectable = canSelect;
    o.evented = canSelect;
  });
  const hit = state.fabric.findTarget(domEvent);
  objs.forEach((o, i) => {
    o.selectable = prev[i][0];
    o.evented = prev[i][1];
  });
  return hit && _isSelectableAnnotation(hit) ? hit : null;
}

function _configureCanvasMode() {
  const state = _editorState;
  if (!state?.fabric) return;
  const hasActive = !!state.fabric.getActiveObject();
  const isEraser = state.tool === 'eraser';
  const isPenFreehand = state.tool === 'pen' && !hasActive;

  state.fabric.isDrawingMode = isPenFreehand;
  state.fabric.selection = false;
  if (isEraser) state.fabric.discardActiveObject();

  const penCursor = _buildPenCursor(state.color);
  const hiCursor = _buildHighlighterCursor(state.color);

  state.fabric.freeDrawingCursor = state.tool === 'pen' ? penCursor : 'crosshair';
  state.fabric.defaultCursor = isEraser
    ? 'none'
    : (hasActive
      ? 'default'
      : (state.tool === 'pen'
        ? penCursor
        : (state.tool === 'highlighter'
          ? hiCursor
          : (_isPlacementTool(state.tool) ? 'crosshair' : 'default'))));
  state.fabric.hoverCursor = isEraser
    ? 'none'
    : (hasActive ? 'move' : (state.tool === 'highlighter' ? hiCursor : 'move'));

  state.fabric.getObjects().forEach((obj) => {
    const interactive = !isEraser && !isPenFreehand && _isSelectableAnnotation(obj);
    obj.selectable = interactive;
    obj.evented = interactive;
  });
  _configureActiveBrush();
  if (state.fabric.upperCanvasEl) {
    state.fabric.upperCanvasEl.style.cursor = isPenFreehand
      ? state.fabric.freeDrawingCursor
      : state.fabric.defaultCursor;
  }
}

function _insertImage(file) {
  const state = _editorState;
  if (!state || !state.page || !file.type.startsWith('image/')) return;

  const reader = new FileReader();
  reader.onload = async () => {
    const image = await _fabricImageFromURL(reader.result);
    const maxW = state.fabric.width * 0.38;
    const maxH = state.fabric.height * 0.38;
    const scale = Math.min(maxW / image.width, maxH / image.height, 1);
    image.set({
      left: (state.fabric.width - image.width * scale) / 2,
      top: (state.fabric.height - image.height * scale) / 2,
      scaleX: scale,
      scaleY: scale,
      selectable: true,
      evented: true,
      hasControls: true,
      hasBorders: true,
      lockRotation: false,
      cornerColor: EDITOR_COLOR,
      borderColor: EDITOR_COLOR,
      cornerStyle: 'circle',
      cornerSize: 13,
      touchCornerSize: 28,
      transparentCorners: false,
      hasRotatingPoint: true,
      lockUniScaling: false,
    });
    _applyRotateControl(image);
    state.fabric.add(image);
    state.fabric.setActiveObject(image);
    _configureCanvasMode();
    _afterFabricChange();
  };
  reader.readAsDataURL(file);
}

export function insertImageIntoActiveEditor(file) {
  if (!_editorState?.page || !_activeContainer?.querySelector('#editor-viewer.editor-viewer--canvas-mode')) {
    return false;
  }
  if (!file || !file.type?.startsWith('image/')) return false;
  _insertImage(file);
  return true;
}

function _applyRotateControl(obj) {
  if (!obj) return;
  obj.controls = { ...(obj.controls || controlsUtils.createObjectDefaultControls()) };
  // Rotate handle at top-center
  obj.controls.mtr = new Control({
    x: 0,
    y: -0.5,
    offsetY: -28,
    sizeX: 24,
    sizeY: 24,
    cursorStyleHandler: controlsUtils.rotationStyleHandler,
    actionHandler: controlsUtils.rotationWithSnapping,
    actionName: 'rotate',
    render: _renderRotateControl,
  });
  // Delete control at top-right corner — anchored like the rotate handle
  obj.controls.deleteControl = new Control({
    x: 0.5,
    y: -0.5,
    offsetX: 18,
    offsetY: -18,
    sizeX: 30,
    sizeY: 30,
    cursorStyle: 'pointer',
    mouseUpHandler: (_eventData, transform) => {
      const canvas = transform.target.canvas;
      if (!canvas) return false;
      const target = transform.target;
      if (target.type === 'activeSelection' && target.getObjects) {
        const objs = target.getObjects();
        canvas.discardActiveObject();
        objs.forEach((o) => canvas.remove(o));
      } else {
        canvas.remove(target);
        canvas.discardActiveObject();
      }
      canvas.requestRenderAll();
      _afterFabricChange();
      return true;
    },
    render: _renderDeleteControl,
  });
  obj.setControlsVisibility({
    ml: true,
    mr: true,
    mt: true,
    mb: true,
    tl: true,
    tr: true,
    bl: true,
    br: true,
    mtr: true,
    deleteControl: true,
  });
  obj.set({
    cornerColor: EDITOR_COLOR,
    borderColor: EDITOR_COLOR,
    cornerStyle: 'circle',
    cornerSize: 11,
    touchCornerSize: 24,
    transparentCorners: false,
    hasRotatingPoint: true,
    padding: 6,
  });
}


function _isFabricImageObject(obj) {
  return !!obj && (obj instanceof FabricImage || obj.isType?.('image') || String(obj.type || '').toLowerCase() === 'image');
}

function _isTextObject(obj) {
  return !!obj && (obj instanceof Textbox || obj instanceof IText || obj.type === 'textbox' || obj.type === 'i-text' || obj.type === 'text');
}

const _ROTATE_SVG_ARC = typeof Path2D !== 'undefined'
  ? new Path2D('M 21 12 a 9 9 0 1 1 -3 -6.7 L 21 8')
  : null;
const _ROTATE_SVG_HEAD = typeof Path2D !== 'undefined'
  ? new Path2D('M 21 3 v 5 h -5')
  : null;

function _renderRotateControl(ctx, left, top) {
  ctx.save();
  try {
    ctx.translate(left, top);

    // Subtle 1px stem connecting to selection box
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.lineTo(0, 28);
    ctx.strokeStyle = EDITOR_COLOR;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Elevated circular handle
    ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = EDITOR_COLOR;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Crisp 24x24 SVG rotate-cw icon scaled to fit cleanly
    ctx.scale(0.54, 0.54);
    ctx.translate(-12, -12);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (_ROTATE_SVG_ARC && _ROTATE_SVG_HEAD) {
      ctx.stroke(_ROTATE_SVG_ARC);
      ctx.stroke(_ROTATE_SVG_HEAD);
    }
  } finally {
    ctx.restore();
  }
}

function _renderDeleteControl(ctx, left, top) {
  ctx.save();
  try {
    ctx.translate(left, top);

    // Drop shadow
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 2;

    // Outer circle — vivid red fill with teal ring for visibility
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#C0392B';
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#FF6B6B';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Trash-can icon drawn in white — lid
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    // lid top bar
    ctx.moveTo(-6, -5);
    ctx.lineTo(6, -5);
    ctx.stroke();
    // lid handle
    ctx.beginPath();
    ctx.moveTo(-2, -5);
    ctx.lineTo(-2, -7.5);
    ctx.lineTo(2, -7.5);
    ctx.lineTo(2, -5);
    ctx.stroke();
    // body
    ctx.beginPath();
    ctx.moveTo(-5, -4);
    ctx.lineTo(-4, 6);
    ctx.lineTo(4, 6);
    ctx.lineTo(5, -4);
    ctx.stroke();
    // inner lines
    ctx.beginPath();
    ctx.moveTo(-1.5, -2);
    ctx.lineTo(-1.5, 4);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(1.5, -2);
    ctx.lineTo(1.5, 4);
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function _handleWheel(evt) {
  const state = _editorState;
  if (!state || !state.page || !evt.ctrlKey) return;
  evt.preventDefault();
  const next = Math.max(0.3, Math.min(3, state.zoom + (evt.deltaY < 0 ? 0.1 : -0.1)));
  state.zoom = parseFloat(next.toFixed(2));
  _applyZoom();
}

function _isDrawTool(tool) {
  return ['pen', 'highlighter', 'eraser'].includes(tool);
}

function _eraserWidth() {
  return Math.max(6, _editorState?.brushWidth || 20);
}

function _hideEraserCursor(viewer) {
  const cursor = viewer?.querySelector('#ed-eraser-cursor');
  if (cursor) cursor.hidden = true;
}

function _updateEraserCursor(viewer, point) {
  const state = _editorState;
  const cursor = viewer?.querySelector('#ed-eraser-cursor');
  if (!cursor || !state || state.tool !== 'eraser' || state.spaceDown || state.panning) {
    if (cursor) cursor.hidden = true;
    return;
  }
  const zoom = state.zoom || 1;
  const size = Math.max(8, _eraserWidth() * zoom);
  cursor.style.width = `${size}px`;
  cursor.style.height = `${size}px`;
  if (point) {
    cursor.style.left = `${point.x * zoom}px`;
    cursor.style.top = `${point.y * zoom}px`;
    cursor.hidden = false;
  }
}

function _pointsToSvgPath(points) {
  if (!points || !points.length) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x} ${p.y} L ${p.x + 0.01} ${p.y + 0.01}`;
  }
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x} ${points[i].y} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function _eraserPointsBounds(points, radius) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return {
    left: minX - radius,
    top: minY - radius,
    right: maxX + radius,
    bottom: maxY + radius,
  };
}

function _applyEraserStrokeToObjects() {
  const state = _editorState;
  if (!state?.fabric || !state.eraserPoints?.length) return;
  const objects = state.fabric.getObjects();
  if (!objects.length) return;

  const width = _eraserWidth();
  const radius = width / 2 + 4;
  const strokeBounds = _eraserPointsBounds(state.eraserPoints, radius);
  const pathData = _pointsToSvgPath(state.eraserPoints);
  if (!pathData) return;

  let updated = false;
  for (const obj of objects) {
    const b = obj.getBoundingRect();
    const intersects = !(
      strokeBounds.right < b.left ||
      strokeBounds.left > b.left + b.width ||
      strokeBounds.bottom < b.top ||
      strokeBounds.top > b.top + b.height
    );
    if (!intersects && !state.eraserLivePaths.has(obj)) continue;

    const strokePath = new Path(pathData, {
      stroke: '#000000',
      strokeWidth: width,
      fill: '',
      strokeLineCap: 'round',
      strokeLineJoin: 'round',
      objectCaching: false,
    });

    if (!obj.clipPath) {
      obj.clipPath = new Group([strokePath], {
        inverted: true,
        absolutePositioned: true,
        objectCaching: false,
      });
    } else if (obj.clipPath instanceof Group || obj.clipPath.type === 'group') {
      const prev = state.eraserLivePaths.get(obj);
      if (prev) obj.clipPath.remove(prev);
      obj.clipPath.add(strokePath);
      obj.clipPath.inverted = true;
      obj.clipPath.absolutePositioned = true;
      obj.clipPath.objectCaching = false;
    } else {
      obj.clipPath = new Group([obj.clipPath, strokePath], {
        inverted: true,
        absolutePositioned: true,
        objectCaching: false,
      });
    }

    state.eraserLivePaths.set(obj, strokePath);
    obj.clipPath.set('dirty', true);
    obj.set('dirty', true);
    updated = true;
    state.erasedAny = true;
  }

  if (updated) {
    state.fabric.requestRenderAll();
  }
}

function _isShapeTool(tool) {
  return ['rect', 'ellipse', 'line', 'arrow'].includes(tool);
}

function _isPlacementTool(tool) {
  return _isShapeTool(tool) || tool === 'text';
}

function _brushWidth() {
  const state = _editorState;
  return state.brushWidth || 3;
}

function _hexToRgba(hex, opacity) {
  const value = hex.replace('#', '');
  const bigint = parseInt(value, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

function _configureActiveBrush() {
  const state = _editorState;
  if (!state?.fabric) return;
  if (!(state.fabric.freeDrawingBrush instanceof PencilBrush)) {
    state.fabric.freeDrawingBrush = new PencilBrush(state.fabric);
  }
  state.fabric.freeDrawingBrush.width = _brushWidth();
  state.fabric.freeDrawingBrush.color = _hexToRgba(state.color, state.opacity);
  state.fabric.freeDrawingBrush.shadow = state.tool === 'highlighter'
    ? new Shadow({ color: 'rgba(255,255,0,0)', blur: 0, offsetX: 0, offsetY: 0 })
    : null;
}

function _straightenHighlightPoint(a, b) {
  if (!a || !b) return b;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dy) <= Math.max(10, Math.abs(dx) * 0.14)) {
    return { x: b.x, y: a.y };
  }
  if (Math.abs(dx) <= Math.max(10, Math.abs(dy) * 0.14)) {
    return { x: a.x, y: b.y };
  }
  return b;
}

function _constrainShapePoint(a, b, tool, shiftKey) {
  if (!shiftKey || !a || !b) return b;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (tool === 'rect' || tool === 'ellipse') {
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    return {
      x: a.x + (dx >= 0 ? size : -size),
      y: a.y + (dy >= 0 ? size : -size),
    };
  }
  if (tool === 'line' || tool === 'arrow') {
    const len = Math.hypot(dx, dy);
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    return {
      x: a.x + Math.cos(angle) * len,
      y: a.y + Math.sin(angle) * len,
    };
  }
  return b;
}

function _shapeStyle(tool) {
  const state = _editorState;
  const strokeWidth = state.shapeWidth || 3;
  return {
    originX: 'left',
    originY: 'top',
    padding: 6,
    fill: 'rgba(0,0,0,0)',
    stroke: _hexToRgba(state.color, state.opacity),
    strokeWidth,
    strokeUniform: true,
    selectable: false,
    evented: false,
    objectCaching: false,
  };
}

function _createShapeObject(a, b, tool) {
  const style = _shapeStyle(tool);
  if (tool === 'rect') {
    return new Rect({ left: a.x, top: a.y, width: 1, height: 1, ...style });
  }
  if (tool === 'ellipse') {
    return new Circle({ left: a.x, top: a.y, radius: 50, scaleX: 0.02, scaleY: 0.02, ...style });
  }
  if (tool === 'arrow') {
    return _makeArrow(a, b, style);
  }
  return new Line([a.x, a.y, b.x, b.y], style);
}

function _updateShapeObject(obj, a, b, tool) {
  if (!obj) return;
  if (tool === 'rect') {
    obj.set({
      left: Math.min(a.x, b.x),
      top: Math.min(a.y, b.y),
      width: Math.abs(b.x - a.x),
      height: Math.abs(b.y - a.y),
    });
    obj.setCoords();
    return;
  }
  if (tool === 'ellipse') {
    const w = Math.max(2, Math.abs(b.x - a.x));
    const h = Math.max(2, Math.abs(b.y - a.y));
    obj.set({
      left: Math.min(a.x, b.x),
      top: Math.min(a.y, b.y),
      radius: 50,
      scaleX: w / 100,
      scaleY: h / 100,
    });
    obj.setCoords();
    return;
  }
  if (tool === 'arrow') {
    const state = _editorState;
    if (!state?.fabric) return;
    const replacement = _makeArrow(a, b, _shapeStyle(tool));
    state.suspendHistory = true;
    state.fabric.remove(obj);
    state.fabric.add(replacement);
    replacement.setCoords();
    state.suspendHistory = false;
    return replacement;
  }
  obj.set({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  obj.setDimensions?.();
  obj.setCoords();
  return obj;
}

function _makeArrow(a, b, style) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const sw = style.strokeWidth || 3;
  const headLength = Math.max(12, Math.min(32, sw * 3.5));
  const headWidth = Math.max(10, Math.min(28, sw * 2.8));

  const lineEndDist = Math.max(0, len - headLength * 0.75);
  const lineEndX = len > 0 ? a.x + (dx / len) * lineEndDist : b.x;
  const lineEndY = len > 0 ? a.y + (dy / len) * lineEndDist : b.y;

  const line = new Line([a.x, a.y, lineEndX, lineEndY], style);
  const triangle = new Triangle({
    left: b.x,
    top: b.y,
    width: headWidth,
    height: headLength,
    fill: style.stroke,
    stroke: style.stroke,
    strokeWidth: 0,
    angle: (angle * 180) / Math.PI + 90,
    originX: 'center',
    originY: 'top',
  });
  return new Group([line, triangle], {
    selectable: false,
    evented: false,
    objectCaching: false,
  });
}

function _isTinyShape(obj) {
  if (!obj) return true;
  const bounds = obj.getBoundingRect();
  return bounds.width < 8 || bounds.height < 8;
}

function _addFabricText(p) {
  const state = _editorState;
  const text = new Textbox('Type text here', {
    left: p.x,
    top: p.y,
    width: 200,
    fill: _hexToRgba(state.color, state.opacity),
    fontSize: state.fontSize || 32,
    fontFamily: state.fontFamily || 'Arial',
    fontWeight: state.bold ? '700' : '400',
    fontStyle: state.italic ? 'italic' : 'normal',
    cornerColor: EDITOR_COLOR,
    borderColor: EDITOR_COLOR,
    cornerStyle: 'circle',
    cornerSize: 11,
    touchCornerSize: 24,
    transparentCorners: false,
    hasRotatingPoint: true,
    editable: true,
  });
  _applyRotateControl(text);
  state.fabric.add(text);
  state.fabric.setActiveObject(text);
  _configureCanvasMode();
  state.fabric.requestRenderAll();
  setTimeout(() => {
    if (text.canvas !== state.fabric || !state.fabric.getObjects().includes(text)) return;
    text.enterEditing();
    text.selectAll();
    state.fabric.requestRenderAll();
  }, 50);
  _afterFabricChange();
}

function _setRgbaAlpha(colorStr, alpha) {
  if (!colorStr || colorStr === 'rgba(0,0,0,0)') return colorStr;
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(String(colorStr));
  if (m) return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${alpha})`;
  if (String(colorStr).startsWith('#')) return _hexToRgba(colorStr, alpha);
  return colorStr;
}

function _applyOpacityToObject(obj, opacity) {
  if (!obj) return;
  if (obj.type === 'group' && obj.getObjects) {
    obj.getObjects().forEach((child) => _applyOpacityToObject(child, opacity));
    return;
  }
  if (_isFabricImageObject(obj)) {
    obj.set('opacity', opacity);
    return;
  }
  if (obj.fill && obj.fill !== 'rgba(0,0,0,0)') obj.set('fill', _setRgbaAlpha(obj.fill, opacity));
  if (obj.stroke) obj.set('stroke', _setRgbaAlpha(obj.stroke, opacity));
}

function _applyColorToObject(obj, color) {
  const state = _editorState;
  const value = _hexToRgba(color, state.opacity);
  if (obj.type === 'group' && obj.getObjects) {
    obj.getObjects().forEach((child) => _applyColorToObject(child, color));
    return;
  }
  if (_isTextObject(obj)) {
    obj.set('fill', value);
    return;
  }
  if (obj.fill && obj.fill !== 'rgba(0,0,0,0)') obj.set('fill', value);
  if (obj.stroke) obj.set('stroke', value);
}

function _currentFabricSnapshot() {
  const state = _editorState;
  if (!state?.fabric) return '[]';
  return JSON.stringify(state.fabric.getObjects().map((obj) => obj.toObject([
    'selectable',
    'evented',
    'objectCaching',
    'strokeUniform',
    'isHighlightStroke',
  ])));
}

let _historyLoadToken = 0;

async function _loadFabricObjects(objects, token = null) {
  const state = _editorState;
  if (!state?.fabric) return;
  const loadToken = ++_historyLoadToken;
  const rawObjects = Array.isArray(objects) ? objects : [];
  const revived = rawObjects.length ? await fabricUtil.enlivenObjects(rawObjects) : [];
  if (loadToken !== _historyLoadToken) return;
  if (token !== null && token !== _pageInitToken) return;

  state.suspendHistory = true;
  const prevRenderOnAddRemove = state.fabric.renderOnAddRemove;
  state.fabric.renderOnAddRemove = false;

  state.fabric.discardActiveObject();
  const existing = state.fabric.getObjects().slice();
  if (existing.length) state.fabric.remove(...existing);

  revived.forEach((obj) => {
    if (_isSelectableAnnotation(obj)) _applyRotateControl(obj);
    state.fabric.add(obj);
  });

  state.fabric.renderOnAddRemove = prevRenderOnAddRemove;
  state.suspendHistory = false;
  _configureCanvasMode();
  state.fabric.renderAll();
  _saveOverlayOnly();
  if (state.page) {
    state.page.hasEdits = _pageHasCanvasEdits();
    if (!state.page.hasEdits) state.page.editedDataUri = null;
    _refreshEditedCard(state.viewer, state.page);
  }
}

async function _setFabricBackground(dataUri, width, height, token = null) {
  const state = _editorState;
  if (!state?.fabric) return;
  if (!dataUri) {
    state.fabric.backgroundImage = null;
    state.fabric.backgroundColor = '#FFFFFF';
    state.fabric.requestRenderAll();
    return;
  }

  const bg = await _fabricImageFromURL(dataUri);
  if (token !== null && token !== _pageInitToken) return;
  bg.set({
    originX: 'left',
    originY: 'top',
    left: 0,
    top: 0,
    scaleX: width / (bg.width || width),
    scaleY: height / (bg.height || height),
    selectable: false,
    evented: false,
  });
  state.fabric.backgroundColor = '#FFFFFF';
  state.fabric.backgroundImage = bg;
  state.fabric.requestRenderAll();
}

async function _fabricImageFromURL(dataUri) {
  return FabricImage.fromURL(dataUri, { crossOrigin: 'anonymous' }, {});
}

function _afterFabricChange() {
  const state = _editorState;
  if (!state || !state.page || state.suspendHistory) return;
  _saveOverlayOnly();
  state.page.hasEdits = _pageHasCanvasEdits();
  const snapshot = _currentFabricSnapshot();
  state.page.history = state.page.history || [];
  if (state.page.history[state.page.history.length - 1] !== snapshot) {
    state.page.history.push(snapshot);
    if (state.page.history.length > 40) state.page.history.shift();
  }
  state.page.redo = [];
}

function _undo() {
  const state = _editorState;
  if (!state?.page?.history || state.page.history.length <= 1) return;
  state.page.redo = state.page.redo || [];
  state.page.redo.push(state.page.history.pop());
  _loadFabricObjects(JSON.parse(state.page.history[state.page.history.length - 1] || '[]'));
}

function _redo() {
  const state = _editorState;
  if (!state?.page?.redo || state.page.redo.length < 1) return;
  const next = state.page.redo.pop();
  state.page.history = state.page.history || [];
  state.page.history.push(next);
  _loadFabricObjects(JSON.parse(next || '[]'));
}

function _clearFabricObjects() {
  const state = _editorState;
  if (!state?.fabric) return;
  state.suspendHistory = true;
  state.fabric.remove(...state.fabric.getObjects());
  state.suspendHistory = false;
  _afterFabricChange();
}

function _saveOverlayOnly() {
  const state = _editorState;
  if (!state || !state.page) return;
  state.page.fabricObjects = JSON.parse(_currentFabricSnapshot());
  // HD: render overlay at 2x resolution for crisp output
  state.page.overlayDataUri = state.fabric.toDataURL({ format: 'png', multiplier: 2 });
}

function _saveCurrentPageEdit(viewer) {
  const state = _editorState;
  if (!state || !state.page) return false;
  _saveOverlayOnly();
  state.page.hasEdits = _pageHasCanvasEdits();
  // HD: export at 2x for full HD output
  state.page.editedDataUri = state.page.hasEdits
    ? state.fabric.toDataURL({ format: 'png', multiplier: 2 })
    : null;
  _refreshEditedCard(viewer, state.page);
  return state.page.hasEdits;
}

function _pageHasCanvasEdits() {
  const state = _editorState;
  return !!state?.fabric && state.fabric.getObjects().length > 0;
}

function _refreshEditedCard(viewer, page) {
  const card = viewer.querySelector(`.editor-page-card[data-page-index="${page.page_number - 1}"]`);
  if (!card) return;
  const stage = card.querySelector('.extractor-thumb-stage');
  if (!stage) return;

  const dataUri = page.editedDataUri || page.thumbnailDataUri || _thumbnailDataUri(page.thumbnail);
  if (dataUri) {
    let img = stage.querySelector('img');
    if (!img) {
      const canvas = stage.querySelector('canvas');
      if (canvas) canvas.remove();
      img = document.createElement('img');
      img.alt = `Page ${page.page_number} preview`;
      img.draggable = false;
      const overlay = stage.querySelector('.extractor-selected-overlay');
      if (overlay) stage.insertBefore(img, overlay);
      else stage.appendChild(img);
    }
    img.src = dataUri;
  }
  const badge = card.querySelector('.ed-edited-badge');
  if (badge) badge.hidden = !(page.hasEdits && page.editedDataUri);
}

function _backToGrid(viewer) {
  const pageNumber = _selectedPage;
  _saveCurrentPageEdit(viewer);
  viewer.classList.remove('editor-viewer--canvas-mode');
  _scrollToStartBtn?.setEnabled(true);
  viewer.querySelector('#ed-page-editor').setAttribute('aria-hidden', 'true');
  const grid = viewer.querySelector('.editor-page-grid');
  if (grid) {
    grid.classList.add('ed-grid--awaiting-pointer');
    grid.addEventListener('pointermove', () => {
      grid.classList.remove('ed-grid--awaiting-pointer');
    }, { once: true });
  }
  if (pageNumber) {
    _updateSelection(viewer, null);
    const card = viewer.querySelector(`.editor-page-card[data-page-index="${pageNumber - 1}"]`);
    if (card) {
      setTimeout(() => {
        card.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }, 50);
    }
  }
}

export function removeEditorPanel() {
  _loadingToolId = null;
  const zone = document.getElementById('drop-zone');
  if (zone) {
    zone.querySelectorAll('.dz-editor-thumb-wrap').forEach((thumb) => thumb.remove());
    if (!zone.querySelector('.dz-pdf-thumb-wrap, .dz-compress-thumb-wrap, .dz-encrypt-thumb-wrap, .dz-merge-thumb-strip')) {
      zone.classList.remove('dz-has-thumb');
    }
  }

  const container = _activeContainer || document.getElementById('explore-section') || document.body;
  const viewer = container.querySelector('#editor-viewer');
  const cardView = container.querySelector('#pdf-tools-card-view');
  if (viewer) viewer.classList.remove('extractor-viewer--visible', 'editor-viewer--canvas-mode');
  if (cardView) {
    cardView.classList.remove('extractor-hidden');
    cardView.style.opacity = '1';
    cardView.style.transform = 'translateY(0)';
  }
  document.body.classList.remove('has-extractor-viewer', 'has-editor-viewer');

  _selectedFile = null;
  _pageCount = 0;
  _pages = [];
  _sessionId = null;
  _selectedPage = null;
  _pdfDoc = null;
  _pdfLoadPromise = null;
  _renderToken += 1;
  if (_editorState) {
    _editorState.page = null;
    _editorState.startPoint = null;
    _editorState.activeShape = null;
  }
}

export function handleEditorFilePicked(file) {
  if (!_isPdfFile(file)) {
    pushNotification({
      type: 'warning',
      message: 'Invalid File Format. Please select a valid PDF file.',
    });
    return;
  }

  const container = document.getElementById('explore-section') || document.body;
  _loadPdfIntoViewer(container, file);
}
