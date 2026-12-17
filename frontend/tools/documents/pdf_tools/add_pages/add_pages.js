/**
 * tools/documents/pdf_tools/add_pages/add_pages.js
 *
 * Interactive PDF Page Number & Header/Footer Designer — ToolCEO
 * Reuses the Watermark editor canvas layout, scanning animation,
 * color/font controls, and Save/auto-save flow.
 *
 * Exports:
 *   handleAddPagesFilesPicked(files)
 *   removeAddPagesPanel()
 */

import { pushNotification } from '../../../../scripts/notificationStore.js';
import {
  getActiveTool,
  setBgJob,
  getBgJob,
  syncBgJobBar,
  clearBgJob,
} from '../../../../scripts/toolstate.js';
import {
  showProgress,
  updateProgress,
  resetZoneContent,
  showDownload,
  showError,
} from '../../../shared/progress.js';
import { getOfflinePdfInfo, renderPdfPageToDataUri } from '../../../shared/pdfRenderer.js';

const BACKEND = 'http://127.0.0.1:8765';
const DEFAULT_COLOR = '#9CA3AF';

let _apFile = null;
let _apBaseName = '';
let _apPageCount = 1;
let _apPageWidth = 595;
let _apPageHeight = 842;
let _apPdfDoc = null;
let _apPageCanvases = [];
let _apActiveContainer = null;
let _apDragController = null;
let _apResizeController = null;
let _apObserver = null;

const AP_DEFAULTS = {
  number_design: 'plain',
  hf_theme: 'none',
  header_text: '',
  footer_text: '',
  font_family: 'helv',
  font_size: 14,
  color: '#111827',
  opacity: 0.95,
  x_pct: 50,
  y_pct: 94,
  start_number: 1,
  skip_first: false,
};

let _opts = { ...AP_DEFAULTS };

const NUMBER_DESIGNS = [
  { id: 'plain',        label: 'Minimal',       sample: '1' },
  { id: 'page_x',       label: 'Page N',        sample: 'Page 1' },
  { id: 'page_x_of_y',  label: 'N of Total',    sample: 'Page 1 of 5' },
  { id: 'x_slash_y',    label: 'Slash',         sample: '1 / 5' },
  { id: 'bracket',      label: 'Bracketed',     sample: '[ 1 ]' },
  { id: 'dash',         label: 'Editorial',     sample: '— 1 —' },
  { id: 'badge_pill',   label: 'Pill Badge',    sample: '1', cls: 'ap-design-preview--pill' },
  { id: 'badge_circle', label: 'Circle Badge',  sample: '1', cls: 'ap-design-preview--circle' },
];

const HF_THEMES = [
  { id: 'none',         label: 'None' },
  { id: 'classic_rule', label: 'Classic Rule' },
  { id: 'minimal_bar',  label: 'Minimal Bar' },
  { id: 'accent_band',  label: 'Accent Band' },
  { id: 'boxed_footer', label: 'Boxed Footer' },
  { id: 'academic',     label: 'Academic' },
];

const QUICK_POSITIONS = [
  { id: 'tl', label: 'Top Left',      x: 10, y: 6 },
  { id: 'tc', label: 'Top Center',    x: 50, y: 6 },
  { id: 'tr', label: 'Top Right',     x: 90, y: 6 },
  { id: 'bl', label: 'Bottom Left',   x: 10, y: 94 },
  { id: 'bc', label: 'Bottom Center', x: 50, y: 94 },
  { id: 'br', label: 'Bottom Right',  x: 90, y: 94 },
];

const COLOR_SWATCHES = [
  '#111827', '#FFFFFF', '#CC0000', '#0EA5E9', '#10B981', '#F59E0B', '#8B5CF6', '#64748B',
];

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function _esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _isPdfFile(file) {
  if (!file) return false;
  const name = (file.name || '').toLowerCase();
  return name.endsWith('.pdf') || file.type === 'application/pdf';
}

function _fontFamilyCss(val) {
  if (val === 'times') return '"Times New Roman", Times, serif';
  if (val === 'cour') return '"Courier New", Courier, monospace';
  return 'Arial, Helvetica, sans-serif';
}

function _formatNumber(design, num, total) {
  switch (design) {
    case 'page_x':      return `Page ${num}`;
    case 'page_x_of_y': return `Page ${num} of ${total}`;
    case 'x_slash_y':   return `${num} / ${total}`;
    case 'bracket':     return `[ ${num} ]`;
    case 'dash':        return `— ${num} —`;
    default:            return String(num);
  }
}

function _replaceTokens(text, num, total) {
  if (!text) return '';
  return String(text)
    .replace(/\{page\}/g, String(num))
    .replace(/\{n\}/g, String(num))
    .replace(/\{total\}/g, String(total));
}

function _hexToRgba(hex, alpha) {
  const clean = String(hex || '#111827').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16) || 17;
  const g = parseInt(full.slice(2, 4), 16) || 24;
  const b = parseInt(full.slice(4, 6), 16) || 39;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function _scrollMainToTool() {
  const main = document.getElementById('main-content');
  if (main) main.scrollTo({ top: 0, behavior: 'smooth' });
}

function _showDropZoneThumbnail(zone, file, color, dataUri = null) {
  if (!zone || !file) return;
  zone.querySelectorAll('.dz-addpages-thumb-wrap').forEach((el) => el.remove());

  const thumbContent = dataUri
    ? `<img class="dz-pdf-thumb-img" src="${dataUri}" alt="PDF preview" draggable="false" />`
    : `<div class="dz-pdf-thumb-fallback" style="color:${color}">PDF</div>`;

  const wrap = document.createElement('div');
  wrap.className = 'dz-pdf-thumb-wrap dz-addpages-thumb-wrap';
  wrap.innerHTML = `
    <div class="dz-pdf-thumb-card">
      <div class="dz-pdf-thumb-frame" style="border: 2px solid ${color}; box-shadow: 0 4px 18px rgba(0,0,0,0.45);">
        ${thumbContent}
      </div>
      <button class="dz-pdf-thumb-remove dz-addpages-thumb-remove" title="Remove file" style="--thumb-color:${color}" aria-label="Remove file">&#x2715;</button>
    </div>
    <span class="dz-pdf-thumb-name">${_esc(file.name)}</span>`;

  zone.classList.add('dz-has-thumb', 'dz-has-add-pages');
  zone.appendChild(wrap);

  wrap.querySelector('.dz-addpages-thumb-remove')?.addEventListener('click', (e) => {
    e.stopPropagation();
    removeAddPagesPanel();
    resetZoneContent(zone);
    import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
      const t = getActiveTool();
      if (t && _updateDropZoneForTool) _updateDropZoneForTool(t);
    }).catch(() => {});
  });
}

// ─── SWAP / VIEWER SHELL (REUSES .wm-viewer) ──────────────────────────────────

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
    cardView = document.createElement('div');
    cardView.id = 'pdf-tools-card-view';
    cardView.className = 'pdf-tools-card-view';
    swap.appendChild(cardView);
  }

  let viewer = target.querySelector('#ap-viewer') || swap.querySelector('#ap-viewer');
  if (!viewer) {
    viewer = document.createElement('div');
    viewer.id = 'ap-viewer';
    viewer.className = 'wm-viewer';
    viewer.innerHTML = _buildViewerHTML();
    swap.appendChild(viewer);
    _wireViewerEvents(viewer);
  }

  return { swap, cardView, viewer };
}

function _buildViewerHTML() {
  const designBtns = NUMBER_DESIGNS.map((d) => `
    <button type="button" class="ap-design-btn${_opts.number_design === d.id ? ' active' : ''}" data-ap-design="${d.id}">
      <span class="ap-design-preview ${d.cls || ''}">${_esc(d.sample)}</span>
      <span class="ap-design-name">${_esc(d.label)}</span>
    </button>`).join('');

  const themeBtns = HF_THEMES.map((t) => `
    <button type="button" class="ap-theme-btn${_opts.hf_theme === t.id ? ' active' : ''}" data-ap-theme="${t.id}">
      <span class="ap-theme-mini" data-theme="${t.id}"></span>
      <span>${_esc(t.label)}</span>
    </button>`).join('');

  const posBtns = QUICK_POSITIONS.map((p) => `
    <button type="button" class="ap-pos-btn" data-ap-pos="${p.id}" data-x="${p.x}" data-y="${p.y}">
      ${_esc(p.label)}
    </button>`).join('');

  const swatches = COLOR_SWATCHES.map((hex) => `
    <button type="button" class="wm-swatch${_opts.color.toUpperCase() === hex ? ' active' : ''}"
            data-ap-color="${hex}" style="background:${hex}" title="${hex}"></button>`).join('');

  return `
    <div class="wm-topbar">
      <div class="wm-topbar-left">
        <button class="wm-back-btn" id="ap-back-btn" type="button" title="Back to PDF tools">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6"/>
          </svg>
          Back
        </button>
        <div class="wm-filename-wrap" title="Output PDF filename">
          <input class="wm-filename-input" id="ap-filename-input" type="text"
                 placeholder="Output filename" maxlength="120" spellcheck="false" />
          <span class="wm-filename-ext">.pdf</span>
        </div>
      </div>
      <div class="wm-topbar-actions">
        <button class="wm-apply-btn" type="button" id="ap-apply-btn">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
            <polyline points="17 21 17 13 7 13 7 21"/>
            <polyline points="7 3 7 8 15 8"/>
          </svg>
          Apply &amp; Save
        </button>
      </div>
    </div>

    <div class="wm-editor-body">
      <div class="wm-preview-col">
        <div class="wm-canvas-scroll" id="ap-canvas-scroll">
          <div class="wm-pages-container" id="ap-pages-container"></div>
        </div>
        <div class="wm-drag-hint">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="5 9 2 12 5 15"/>
            <polyline points="9 5 12 2 15 5"/>
            <polyline points="15 19 12 22 9 19"/>
            <polyline points="19 9 22 12 19 15"/>
            <line x1="2" y1="12" x2="22" y2="12"/>
            <line x1="12" y1="2" x2="12" y2="22"/>
          </svg>
          Click anywhere on a page or drag the page number to position it
        </div>
      </div>

      <div class="wm-controls-col">
        <div class="wm-controls-inner">

          <div class="wm-section">
            <div class="wm-section-head">Page Number Design</div>
            <div class="ap-design-grid">${designBtns}</div>
          </div>

          <div class="wm-section">
            <div class="wm-section-head">Header &amp; Footer Theme</div>
            <div class="ap-theme-grid">${themeBtns}</div>
            <label class="wm-label" for="ap-header-text">Header Text <span class="wm-val-badge">Optional</span></label>
            <input class="wm-text-input" id="ap-header-text" type="text" placeholder="e.g. Confidential — Page {page}" maxlength="80" />
            <label class="wm-label" for="ap-footer-text">Footer Text <span class="wm-val-badge">Optional</span></label>
            <input class="wm-text-input" id="ap-footer-text" type="text" placeholder="e.g. Company Name · {page}/{total}" maxlength="80" />
          </div>

          <div class="wm-section">
            <div class="wm-section-head">Quick Position</div>
            <div class="ap-pos-grid">${posBtns}</div>
          </div>

          <div class="wm-section">
            <div class="wm-section-head">Typography &amp; Range</div>
            <label class="wm-label" for="ap-font">Font Family</label>
            <select class="wm-select" id="ap-font">
              <option value="helv">Helvetica / Arial</option>
              <option value="times">Times New Roman</option>
              <option value="cour">Courier Mono</option>
            </select>

            <label class="wm-label" for="ap-size">
              Font Size <span class="wm-val-badge" id="ap-size-val">${_opts.font_size}pt</span>
            </label>
            <input class="wm-slider" id="ap-size" type="range" min="8" max="48" step="1" value="${_opts.font_size}" />

            <div class="ap-row-2">
              <div>
                <label class="wm-label" for="ap-start-num">Start At</label>
                <input class="ap-num-input" id="ap-start-num" type="number" min="1" max="9999" value="${_opts.start_number}" />
              </div>
              <div style="display:flex;align-items:flex-end;padding-bottom:6px;">
                <label class="ap-checkbox-row">
                  <input type="checkbox" id="ap-skip-first" />
                  <span>Skip page 1</span>
                </label>
              </div>
            </div>
          </div>

          <div class="wm-section">
            <div class="wm-section-head">Color &amp; Opacity</div>
            <div class="wm-color-row">
              ${swatches}
              <label class="wm-custom-color" title="Custom color">
                <input type="color" id="ap-color-picker" value="${_opts.color}" />
                <span class="wm-custom-color-ring" id="ap-custom-ring" style="background:${_opts.color}"></span>
              </label>
            </div>
            <label class="wm-label" for="ap-opacity">
              Opacity <span class="wm-val-badge" id="ap-opacity-val">${Math.round(_opts.opacity * 100)}%</span>
            </label>
            <input class="wm-slider" id="ap-opacity" type="range" min="10" max="100" step="5" value="${Math.round(_opts.opacity * 100)}" />
          </div>

        </div>
      </div>
    </div>`;
}

// ─── PAGE RENDERING & OVERLAY SYNC ────────────────────────────────────────────

function _previewWidthPx(viewer) {
  const scroll = viewer?.querySelector('#ap-canvas-scroll');
  const colW = scroll?.clientWidth || 720;
  return Math.max(320, Math.min(720, colW - 48));
}

async function _renderPages(viewer) {
  const container = viewer.querySelector('#ap-pages-container');
  if (!container || !_apPdfDoc) return;

  container.innerHTML = '';
  _apPageCanvases = [];

  const targetW = _previewWidthPx(viewer);
  const aspect = _apPageHeight / Math.max(_apPageWidth, 1);
  const targetH = Math.round(targetW * aspect);

  for (let p = 1; p <= _apPageCount; p += 1) {
    const wrap = document.createElement('div');
    wrap.className = 'wm-page-wrap ap-page-wrap';
    wrap.dataset.pageNum = String(p);
    wrap.style.width = `${targetW}px`;
    wrap.style.height = `${targetH}px`;

    const img = document.createElement('img');
    img.className = 'wm-page-canvas';
    img.alt = `Page ${p}`;
    img.draggable = false;
    wrap.appendChild(img);

    const hfLayer = document.createElement('div');
    hfLayer.className = 'ap-hf-layer';
    wrap.appendChild(hfLayer);

    const numEl = document.createElement('div');
    numEl.className = 'ap-number-overlay';
    numEl.dataset.pageNum = String(p);
    wrap.appendChild(numEl);

    const badge = document.createElement('span');
    badge.className = 'wm-page-badge';
    badge.textContent = `${p} / ${_apPageCount}`;
    wrap.appendChild(badge);

    container.appendChild(wrap);
    _apPageCanvases.push({ pageNum: p, wrap, img, hfLayer, numEl, rendered: false });
  }

  _syncAllOverlays(viewer);
  _wirePageInteractions(viewer);

  // Lazy-render visible pages first using IntersectionObserver
  if (_apObserver) _apObserver.disconnect();
  const scrollRoot = viewer.querySelector('#ap-canvas-scroll');
  _apObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const pNum = parseInt(entry.target.dataset.pageNum, 10);
      const item = _apPageCanvases.find((c) => c.pageNum === pNum);
      if (item && !item.rendered) {
        item.rendered = true;
        _renderSinglePage(item, targetW);
      }
    });
  }, { root: scrollRoot, rootMargin: '300px 0px' });

  _apPageCanvases.forEach((item) => _apObserver.observe(item.wrap));
}

async function _renderSinglePage(item, targetW) {
  if (!_apPdfDoc) return;
  try {
    const page = await _apPdfDoc.getPage(item.pageNum);
    const vp = page.getViewport({ scale: 1.0 });
    const scale = Math.min(2.0, (targetW * 1.5) / Math.max(vp.width, 1));
    const uri = await renderPdfPageToDataUri(page, scale);
    item.img.src = uri;
  } catch (_) {}
}

function _syncAllOverlays(viewer) {
  const scaleFactor = (_previewWidthPx(viewer) / Math.max(_apPageWidth, 1));
  const displayFontSize = Math.max(9, Math.round(_opts.font_size * scaleFactor));
  const rgba = _hexToRgba(_opts.color, _opts.opacity);
  const softRgba = _hexToRgba(_opts.color, Math.min(1, _opts.opacity * 0.45));
  const tintRgba = _hexToRgba(_opts.color, Math.min(0.22, _opts.opacity * 0.14));
  const fontCss = _fontFamilyCss(_opts.font_family);

  _apPageCanvases.forEach(({ pageNum, hfLayer, numEl }) => {
    const isSkipped = _opts.skip_first && pageNum === 1;
    if (isSkipped) {
      hfLayer.innerHTML = '';
      numEl.style.display = 'none';
      return;
    }

    const displayNum = (_opts.start_number || 1) + (pageNum - 1);
    numEl.style.display = '';
    numEl.textContent = _formatNumber(_opts.number_design, displayNum, _apPageCount);
    numEl.style.left = `${_opts.x_pct}%`;
    numEl.style.top = `${_opts.y_pct}%`;
    numEl.style.fontFamily = fontCss;
    numEl.style.fontSize = `${displayFontSize}px`;
    numEl.style.fontWeight = '600';
    numEl.style.color = rgba;

    numEl.classList.toggle('ap-number-overlay--pill', _opts.number_design === 'badge_pill');
    numEl.classList.toggle('ap-number-overlay--circle', _opts.number_design === 'badge_circle');
    if (_opts.number_design === 'badge_pill' || _opts.number_design === 'badge_circle') {
      numEl.style.borderColor = rgba;
      numEl.style.background = tintRgba;
    } else {
      numEl.style.borderColor = 'rgba(56, 189, 248, 0.55)';
      numEl.style.background = 'rgba(255, 255, 255, 0.08)';
    }

    // Header & Footer theme preview
    let hfHtml = '';
    const t = _opts.hf_theme;
    if (t && t !== 'none') {
      if (t === 'classic_rule') {
        hfHtml += `<div class="ap-hf-rule-top" style="background:${softRgba}"></div>`;
        hfHtml += `<div class="ap-hf-rule-bot" style="background:${softRgba}"></div>`;
      } else if (t === 'minimal_bar') {
        hfHtml += `<div class="ap-hf-rule-bot" style="height:2px;background:${rgba};opacity:0.65"></div>`;
      } else if (t === 'accent_band') {
        hfHtml += `<div class="ap-hf-band-top" style="background:${tintRgba}"></div>`;
        hfHtml += `<div class="ap-hf-band-bot" style="background:${tintRgba}"></div>`;
      } else if (t === 'boxed_footer') {
        hfHtml += `<div class="ap-hf-box-bot" style="border-color:${softRgba};background:${tintRgba}"></div>`;
      } else if (t === 'academic') {
        hfHtml += `<div class="ap-hf-rule-top" style="height:1.5px;background:${rgba};opacity:0.65"></div>`;
      }

      const hfSize = Math.max(8, Math.round(displayFontSize * 0.85));
      const hTxt = _replaceTokens(_opts.header_text, displayNum, _apPageCount);
      const fTxt = _replaceTokens(_opts.footer_text, displayNum, _apPageCount);
      if (hTxt) {
        hfHtml += `<div class="ap-hf-text-top" style="font-family:${fontCss};font-size:${hfSize}px;color:${rgba};opacity:0.85">${_esc(hTxt)}</div>`;
      }
      if (fTxt) {
        hfHtml += `<div class="ap-hf-text-bot" style="font-family:${fontCss};font-size:${hfSize}px;color:${rgba};opacity:0.85">${_esc(fTxt)}</div>`;
      }
    }
    hfLayer.innerHTML = hfHtml;
  });
}

function _wirePageInteractions(viewer) {
  if (_apDragController) _apDragController.abort();
  _apDragController = new AbortController();
  const { signal } = _apDragController;

  let activeWrap = null;
  let draggingOverlay = null;

  const updatePosFromClient = (clientX, clientY, wrap) => {
    const rect = wrap.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const xPct = Math.max(4, Math.min(96, ((clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(3, Math.min(97, ((clientY - rect.top) / rect.height) * 100));
    _opts.x_pct = parseFloat(xPct.toFixed(1));
    _opts.y_pct = parseFloat(yPct.toFixed(1));
    viewer.querySelectorAll('.ap-pos-btn').forEach((b) => b.classList.remove('active'));
    _syncAllOverlays(viewer);
  };

  _apPageCanvases.forEach(({ wrap, numEl }) => {
    numEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      activeWrap = wrap;
      draggingOverlay = numEl;
      numEl.classList.add('is-dragging');
      updatePosFromClient(e.clientX, e.clientY, wrap);
    }, { signal });

    // Click anywhere on page to snap the page number there
    wrap.addEventListener('pointerdown', (e) => {
      if (e.target === numEl || numEl.contains(e.target)) return;
      updatePosFromClient(e.clientX, e.clientY, wrap);
    }, { signal });
  });

  window.addEventListener('pointermove', (e) => {
    if (!activeWrap) return;
    updatePosFromClient(e.clientX, e.clientY, activeWrap);
  }, { signal });

  window.addEventListener('pointerup', () => {
    if (draggingOverlay) draggingOverlay.classList.remove('is-dragging');
    activeWrap = null;
    draggingOverlay = null;
  }, { signal });
}

// ─── CONTROLS WIRING ──────────────────────────────────────────────────────────

function _wireViewerEvents(viewer) {
  viewer.querySelector('#ap-back-btn')?.addEventListener('click', () => {
    _closeViewer(_apActiveContainer);
  });

  viewer.querySelector('#ap-apply-btn')?.addEventListener('click', () => {
    const rawName = viewer.querySelector('#ap-filename-input')?.value?.trim() || `${_apBaseName}_numbered`;
    _submitNumbering(_apFile, { ..._opts }, rawName);
  });

  viewer.querySelectorAll('[data-ap-design]').forEach((btn) => {
    btn.addEventListener('click', () => {
      _opts.number_design = btn.dataset.apDesign;
      viewer.querySelectorAll('[data-ap-design]').forEach((b) => b.classList.toggle('active', b === btn));
      _syncAllOverlays(viewer);
    });
  });

  viewer.querySelectorAll('[data-ap-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      _opts.hf_theme = btn.dataset.apTheme;
      viewer.querySelectorAll('[data-ap-theme]').forEach((b) => b.classList.toggle('active', b === btn));
      _syncAllOverlays(viewer);
    });
  });

  viewer.querySelectorAll('[data-ap-pos]').forEach((btn) => {
    btn.addEventListener('click', () => {
      _opts.x_pct = parseFloat(btn.dataset.x) || 50;
      _opts.y_pct = parseFloat(btn.dataset.y) || 94;
      viewer.querySelectorAll('[data-ap-pos]').forEach((b) => b.classList.toggle('active', b === btn));
      _syncAllOverlays(viewer);
    });
  });

  viewer.querySelector('#ap-header-text')?.addEventListener('input', (e) => {
    _opts.header_text = e.target.value;
    _syncAllOverlays(viewer);
  });

  viewer.querySelector('#ap-footer-text')?.addEventListener('input', (e) => {
    _opts.footer_text = e.target.value;
    _syncAllOverlays(viewer);
  });

  viewer.querySelector('#ap-font')?.addEventListener('change', (e) => {
    _opts.font_family = e.target.value;
    _syncAllOverlays(viewer);
  });

  const sizeSlider = viewer.querySelector('#ap-size');
  const sizeVal = viewer.querySelector('#ap-size-val');
  sizeSlider?.addEventListener('input', () => {
    _opts.font_size = parseInt(sizeSlider.value, 10) || 14;
    if (sizeVal) sizeVal.textContent = `${_opts.font_size}pt`;
    _syncAllOverlays(viewer);
  });

  viewer.querySelector('#ap-start-num')?.addEventListener('input', (e) => {
    _opts.start_number = Math.max(1, parseInt(e.target.value, 10) || 1);
    _syncAllOverlays(viewer);
  });

  viewer.querySelector('#ap-skip-first')?.addEventListener('change', (e) => {
    _opts.skip_first = !!e.target.checked;
    _syncAllOverlays(viewer);
  });

  const colorPicker = viewer.querySelector('#ap-color-picker');
  const customRing = viewer.querySelector('#ap-custom-ring');
  const setColor = (hex) => {
    _opts.color = hex;
    if (colorPicker) colorPicker.value = hex;
    if (customRing) customRing.style.background = hex;
    viewer.querySelectorAll('[data-ap-color]').forEach((s) => {
      s.classList.toggle('active', s.dataset.apColor.toUpperCase() === hex.toUpperCase());
    });
    _syncAllOverlays(viewer);
  };

  viewer.querySelectorAll('[data-ap-color]').forEach((swatch) => {
    swatch.addEventListener('click', () => setColor(swatch.dataset.apColor));
  });
  colorPicker?.addEventListener('input', (e) => setColor(e.target.value));

  const opSlider = viewer.querySelector('#ap-opacity');
  const opVal = viewer.querySelector('#ap-opacity-val');
  opSlider?.addEventListener('input', () => {
    const pct = parseInt(opSlider.value, 10) || 95;
    _opts.opacity = pct / 100;
    if (opVal) opVal.textContent = `${pct}%`;
    _syncAllOverlays(viewer);
  });
}

// ─── VIEWER LIFECYCLE ─────────────────────────────────────────────────────────

function _showViewer(container, color) {
  const { cardView, viewer } = _getSwapParts(container);
  if (!cardView || !viewer) return;

  viewer.style.setProperty('--ap-color', color);
  viewer.style.setProperty('--wm-accent', color);
  document.body.classList.add('has-wm-viewer');

  cardView.style.opacity = '0';
  cardView.style.transform = 'translateY(8px)';
  setTimeout(() => {
    cardView.classList.add('wm-hidden');
    viewer.classList.add('wm-viewer--visible');

    requestAnimationFrame(() => {
      if (_apPdfDoc) _renderPages(viewer);
    });

    const mainContent = document.getElementById('main-content');
    if (mainContent && viewer) {
      const top = viewer.getBoundingClientRect().top + mainContent.scrollTop - 70;
      mainContent.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  }, 300);

  if (_apResizeController) _apResizeController.abort();
  _apResizeController = new AbortController();
  let timer = null;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (viewer.classList.contains('wm-viewer--visible')) {
        _renderPages(viewer);
      }
    }, 150);
  }, { signal: _apResizeController.signal });
}

function _closeViewer(container) {
  const target = container || _apActiveContainer || document.getElementById('explore-section') || document.body;
  const swap = target.querySelector('#pdf-tools-swap') || document.getElementById('pdf-tools-swap');
  const cardView = swap?.querySelector('#pdf-tools-card-view') || target.querySelector('#pdf-tools-card-view');
  const viewer = swap?.querySelector('#ap-viewer') || target.querySelector('#ap-viewer') || document.getElementById('ap-viewer');
  if (viewer) viewer.classList.remove('wm-viewer--visible');
  if (cardView) {
    cardView.classList.remove('wm-hidden');
    cardView.style.opacity = '1';
    cardView.style.transform = 'translateY(0)';
  }
  document.body.classList.remove('has-wm-viewer');
}

export function removeAddPagesPanel() {
  if (_apDragController) { _apDragController.abort(); _apDragController = null; }
  if (_apResizeController) { _apResizeController.abort(); _apResizeController = null; }
  if (_apObserver) { _apObserver.disconnect(); _apObserver = null; }

  const zone = document.getElementById('drop-zone');
  if (zone) {
    zone.querySelectorAll('.dz-addpages-thumb-wrap').forEach((el) => el.remove());
    zone.classList.remove('dz-has-add-pages');
    if (!zone.querySelector('.dz-pdf-thumb-wrap, .dz-compress-thumb-wrap, .dz-encrypt-thumb-wrap, .dz-merge-thumb-strip')) {
      zone.classList.remove('dz-has-thumb');
    }
  }

  _closeViewer(_apActiveContainer);
  _apFile = null;
  _apBaseName = '';
  _apPdfDoc = null;
  _apPageCanvases = [];
  _opts = { ...AP_DEFAULTS };
}

// ─── FILE INTAKE & SCANNING ANIMATION ─────────────────────────────────────────

async function _loadPdfIntoViewer(container, file) {
  const tool = getActiveTool();
  const color = (tool && tool.color) || DEFAULT_COLOR;
  const zone = document.getElementById('drop-zone');

  if (zone) {
    removeAddPagesPanel();
    resetZoneContent(zone);
    showProgress(zone, 10, color, 'Reading PDF offline…', tool?.id);
  }

  try {
    const info = await getOfflinePdfInfo(file, 0.5);
    const pdfDoc = info.pdfDoc;
    const page1 = await pdfDoc.getPage(1);
    const vp = page1.getViewport({ scale: 1.0 });

    _apFile = file;
    _apBaseName = (file.name || 'document').replace(/\.[^.]+$/, '');
    _apPageCount = info.pageCount || 1;
    _apPdfDoc = pdfDoc;
    _apPageWidth = Math.round(vp.width) || 595;
    _apPageHeight = Math.round(vp.height) || 842;
    _apActiveContainer = container || document.getElementById('explore-section') || document.body;
    _opts = { ...AP_DEFAULTS };

    if (zone) {
      updateProgress(zone, 100, color, tool?.id);
      resetZoneContent(zone);
      _showDropZoneThumbnail(zone, file, color, info.thumbnail);
    }

    const { viewer } = _getSwapParts(_apActiveContainer);
    if (viewer) {
      const fnInput = viewer.querySelector('#ap-filename-input');
      if (fnInput) fnInput.value = `${_apBaseName}_numbered`;
      _showViewer(_apActiveContainer, color);
    }
  } catch (err) {
    if (zone) showError(zone, `Could not read PDF: ${err.message}`, tool?.id);
  }
}

export async function handleAddPagesFilesPicked(files) {
  const arr = Array.isArray(files) ? files : Array.from(files || []);
  const file = arr[0];
  if (!file || !_isPdfFile(file)) {
    pushNotification({
      type: 'warning',
      message: 'Invalid File Format. Please select a valid PDF file.',
    });
    return;
  }

  const container = document.getElementById('explore-section') || document.body;
  await _loadPdfIntoViewer(container, file);
}

// ─── SUBMIT & AUTO-SAVE ───────────────────────────────────────────────────────

async function _submitNumbering(file, opts, outputFilename) {
  const tool = getActiveTool();
  if (!tool || !file) return;

  _closeViewer(_apActiveContainer);
  _scrollMainToTool();
  requestAnimationFrame(() => {
    _scrollMainToTool();
    requestAnimationFrame(_scrollMainToTool);
  });

  const zone = document.getElementById('drop-zone');
  const color = tool.color || DEFAULT_COLOR;
  const earlyFilename = `${_apBaseName || 'document'}_numbered.pdf`;

  const fd = new FormData();
  fd.append('file', file);
  fd.append('number_design', opts.number_design || 'plain');
  fd.append('hf_theme', opts.hf_theme || 'none');
  fd.append('header_text', opts.header_text || '');
  fd.append('footer_text', opts.footer_text || '');
  fd.append('font_family', opts.font_family || 'helv');
  fd.append('font_size', String(opts.font_size || 14));
  fd.append('color', opts.color || '#111827');
  fd.append('opacity', String(opts.opacity ?? 0.95));
  fd.append('x_pct', String(opts.x_pct ?? 50));
  fd.append('y_pct', String(opts.y_pct ?? 94));
  fd.append('start_number', String(opts.start_number || 1));
  fd.append('skip_first', String(!!opts.skip_first));
  fd.append('output_filename', outputFilename || earlyFilename);

  showProgress(zone, 10, color, 'Adding Page Numbers…', tool.id);
  const clientJobKey = setBgJob({ jobId: null, tool, filename: earlyFilename, progress: 5, state: 'submitting', sse: null });

  let jobId;
  try {
    const res = await fetch(`${BACKEND}/api/pdf/add-pages/number`, { method: 'POST', body: fd });
    const json = await res.json();
    if (!res.ok) {
      const detail = json.detail;
      const msg = Array.isArray(detail)
        ? detail.map((d) => d.msg || JSON.stringify(d)).join('; ')
        : (typeof detail === 'string' ? detail : JSON.stringify(detail));
      throw new Error(msg || `Server error ${res.status}`);
    }
    jobId = json.job_id;
  } catch (err) {
    showError(zone, err.message || 'Could not apply page numbers.', tool.id);
    clearBgJob(clientJobKey);
    return;
  }

  const sse = new EventSource(`${BACKEND}/api/progress/${jobId}`);
  let lastPct = 0;
  setBgJob({ jobId, tool, filename: earlyFilename, progress: 10, state: 'running', sse });

  sse.onmessage = (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    const { state, progress, error } = data;
    const pct = Math.max(lastPct, typeof progress === 'number' ? progress : lastPct);
    lastPct = pct;

    const bg = getBgJob(jobId);
    if (bg && bg.jobId === jobId) {
      bg.progress = Math.max(10, Math.min(100, pct));
      bg.state = state === 'done' ? 'done' : (state === 'error' ? 'error' : 'running');
      if (data.filename) bg.filename = data.filename;
      syncBgJobBar();
    }

    if (state === 'running' || state === 'pending') {
      updateProgress(zone, Math.max(10, Math.min(90, pct)), color, tool.id);
      return;
    }

    sse.close();

    if (state === 'done') {
      updateProgress(zone, 100, color, tool.id);
      if (getActiveTool()?.id === tool.id) {
        removeAddPagesPanel();
      }
      const dlName = data.filename || earlyFilename;
      const onReset = () => {
        removeAddPagesPanel();
        const activeTool = getActiveTool();
        if (activeTool) {
          import('../../../../scripts/dropzone.js')
            .then(({ _updateDropZoneForTool }) => { if (_updateDropZoneForTool) _updateDropZoneForTool(activeTool); })
            .catch(() => {});
        }
      };
      setTimeout(() => showDownload(zone, dlName, jobId, color, onReset, tool.id), 200);
      _scrollMainToTool();
      return;
    }

    if (state === 'error') {
      showError(zone, error || 'Page numbering failed. Please try again.', tool.id);
    }
  };

  sse.onerror = () => {
    sse.close();
    showError(zone, 'Lost connection to backend server.', tool.id);
  };
}
