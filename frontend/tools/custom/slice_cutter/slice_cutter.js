/**
 * tools/custom/slice_cutter/slice_cutter.js
 *
 * Slice Cutter — session-based image crop tool for ToolCEO.
 *
 * UX layout (matches ToolCEO conventions):
 *  • Drop-zone  → compact image preview card (identical to image_preview.js style)
 *  • #explore-section → full slice cutter workspace replaces the tool cards
 *
 * When the user removes the image (clicks ×) or switches tools, both areas
 * are restored to their original state.
 *
 * API (FastAPI backend at port 8765):
 *   POST   /api/slice-cutter/session
 *   GET    /api/slice-cutter/sessions/:id/source
 *   POST   /api/slice-cutter/extract
 *   DELETE /api/slice-cutter/sessions/:id/assets/:aid
 *   GET    /api/slice-cutter/sessions/:id/export
 *   DELETE /api/slice-cutter/sessions/:id
 *
 * Exports:
 *   handleSliceCutterFilePicked(file)  — called by dropzone.js on file pick/drop
 *   removeSliceCutterPanel()           — called by dropzone.js on tool-change / reset
 */

import { getActiveTool, setActiveTool } from '../../../scripts/toolstate.js';
import { clearToolFileState }           from '../../../scripts/fileState.js';
import { pushNotification }             from '../../../scripts/notificationStore.js';
import { restoreCustomToolsCard }       from '../../../scripts/customTools.js';
import { resetZoneContent, showProgress, showDownloadBlobCard } from '../../shared/progress.js';

const _backend    = () => window.TOOLCEO_BACKEND_URL || 'http://127.0.0.1:8765';
const SLICE_COLOR = '#C49A6C';
const MIN_CROP_PX = 4;

// ── module state ──────────────────────────────────────────────────────────────
let _sessionId   = null;
let _assets      = [];
let _busy        = false;
let _zoom        = 1;
let _zoomMode    = 'fit';
let _naturalW    = 0;
let _naturalH    = 0;
let _imageReady  = false;
let _dragging    = false;
let _startClient = null;
let _mode        = 'rectangular-crop'; // 'rectangular-crop' | 'draw-cut'
let _drawPoints  = [];
let _previewOpen = false;
let _dzObjectUrl = null;   // object URL used in the drop-zone preview card
let _sourceStem  = 'slice-cutter';

// DOM refs — slice cutter workspace (in explore-section)
let _workspace   = null;
let _frame       = null;
let _img         = null;
let _selection   = null;
let _lassoSvg    = null;
let _lassoFill   = null;
let _lassoStroke = null;
let _lassoStart  = null;
let _assetList   = null;
let _assetEmpty  = null;
let _countEl     = null;
let _statusEl    = null;
let _zoomLabel   = null;
let _dlBtn       = null;
let _modal       = null;
let _modalImg    = null;
let _modalCap    = null;
let _resizeObs   = null;

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

export function handleSliceCutterFilePicked(file) {
  if (_busy) return;

  if (!_acceptedFile(file)) {
    pushNotification({
      type: 'warning',
      message: 'Invalid Image Format',
      detail: 'Slice Cutter accepts PNG, JPEG, and WebP images.',
    });
    return;
  }

  if (_sessionId && _assets.length) {
    if (!window.confirm('Replace the current image and clear all extracted assets?')) {
      return;
    }
  }

  _injectDropZonePreview(file);
  _startUpload(file);
}

export function removeSliceCutterPanel() {
  _removeDzPreview();
  _removeWorkspace();
  _resetState();
}

// ─────────────────────────────────────────────────────────────────────────────
// Drop-zone compact preview  (same card style as image_preview.js)
// ─────────────────────────────────────────────────────────────────────────────

function _injectDropZonePreview(file) {
  const zone = document.getElementById('drop-zone');
  if (!zone) return;

  resetZoneContent(zone);
  _removeDzPreview();

  if (_dzObjectUrl) { URL.revokeObjectURL(_dzObjectUrl); _dzObjectUrl = null; }

  const ext = _fileExt(file.name);
  const fmtLabels = { '.jpg': 'JPEG', '.jpeg': 'JPEG', '.png': 'PNG', '.webp': 'WEBP' };
  const formatLabel = fmtLabels[ext] || ext.replace('.', '').toUpperCase();
  const sizeLabel   = _fmtSize(file.size);

  _dzObjectUrl = URL.createObjectURL(file);

  const wrap = document.createElement('div');
  wrap.className = 'dz-img-preview-wrap sc-dz-preview';
  wrap.style.setProperty('--img-prev-color', SLICE_COLOR);

  wrap.innerHTML = `
    <div class="dz-img-preview-card">
      <div class="dz-img-preview-frame">
        <img class="dz-img-preview-img" src="${_esc(_dzObjectUrl)}"
             alt="${_esc(file.name)}" draggable="false"/>
      </div>
      <button class="dz-img-preview-remove" type="button" aria-label="Remove image">&#x2715;</button>
    </div>
    <span class="dz-img-preview-name" title="${_esc(file.name)}">${_esc(file.name)}</span>
    <div class="dz-img-preview-meta">
      <span class="dz-img-preview-size">${sizeLabel}</span>
      <span class="dz-img-preview-fmt">${formatLabel}</span>
    </div>`;

  zone.appendChild(wrap);
  zone.classList.add('dz-has-img-preview');

  wrap.querySelector('.dz-img-preview-remove').addEventListener('click', (e) => {
    e.stopPropagation();
    const prev = _sessionId;
    if (prev) _deleteSession(prev);
    _clearAssetUrls();
    clearToolFileState('slice-cutter');
    removeSliceCutterPanel();
    restoreCustomToolsCard('slice-cutter');
    // Restore tool-selected appearance
    const tool = getActiveTool();
    if (tool) setActiveTool({ ...tool });
  });
}

function _removeDzPreview() {
  const zone = document.getElementById('drop-zone');
  if (zone) {
    zone.querySelectorAll('.sc-dz-preview').forEach((el) => el.remove());
    zone.classList.remove('dz-has-img-preview');
  }
  if (_dzObjectUrl) { URL.revokeObjectURL(_dzObjectUrl); _dzObjectUrl = null; }
}

// ─────────────────────────────────────────────────────────────────────────────
// Upload & session
// ─────────────────────────────────────────────────────────────────────────────

function _stemOf(name) {
  const base = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
  const dot = base.lastIndexOf('.');
  const raw = dot > 0 ? base.slice(0, dot) : base;
  const clean = raw.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._-]+|[._-]+$/g, '');
  return clean || 'slice-cutter';
}

async function _startUpload(file) {
  _sourceStem = _stemOf(file?.name);
  _setBusy(true);
  _buildWorkspace();   // inject workspace skeleton with loading spinner

  const mainContent = document.getElementById('main-content');
  const exploreSection = document.getElementById('explore-section');
  if (mainContent && exploreSection) {
    mainContent.scrollTo({ top: Math.max(0, exploreSection.offsetTop - 16), behavior: 'smooth' });
  }

  try {
    const fd = new FormData();
    fd.append('image', file, file.name || 'upload');
    const res = await fetch(`${_backend()}/api/slice-cutter/session`, { method: 'POST', body: fd });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error((data.detail && data.detail.error) || `Server error ${res.status}`);
    }
    const created = await res.json();
    if (!_workspace || !_img) return;

    const prev = _sessionId;
    _sessionId = created.sessionId;
    if (prev) _deleteSession(prev);

    _naturalW = created.width;
    _naturalH = created.height;
    _imageReady = false;

    const fmt = created.format === 'jpeg' ? 'JPEG' : (created.format || '').toUpperCase();
    _setStatus(`${fmt} · ${created.width}×${created.height}${created.hasAlpha ? ' · transparent' : ''} — drag to crop`);

    _img.src = `${_backend()}/api/slice-cutter/sessions/${_sessionId}/source?t=${Date.now()}`;
    if (_img.complete && _img.naturalWidth > 0) {
      _onImageLoad();
    }
  } catch (err) {
    _hideSpinner();
    _setStatus(err.message || 'Upload failed.', true);
    pushNotification({ type: 'error', message: 'Upload failed', detail: err.message });
  } finally {
    _setBusy(false);
  }
}

function _deleteSession(id) {
  fetch(`${_backend()}/api/slice-cutter/sessions/${id}`, { method: 'DELETE' }).catch(() => {});
}

// ─────────────────────────────────────────────────────────────────────────────
// Workspace DOM — rendered into #explore-section
// ─────────────────────────────────────────────────────────────────────────────

function _buildWorkspace() {
  const exploreSection = document.getElementById('explore-section');
  if (!exploreSection) return;

  _removeWorkspace();

  _workspace = document.createElement('div');
  _workspace.className = 'sc-workspace';
  _workspace.innerHTML = `
    <div class="sc-layout">

      <!-- ── Canvas column ── -->
      <div class="sc-canvas-col">
        <div class="sc-toolbar">
          <div class="sc-toolbar-left">
            <div class="sc-mode-switch" role="group" aria-label="Crop mode">
              <button class="sc-mode-btn sc-mode-btn--active" data-mode="rectangular-crop" type="button" title="Rectangular Cut">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                  <rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3 2"/>
                </svg>
                Rectangular Cut
              </button>
              <button class="sc-mode-btn" data-mode="draw-cut" type="button" title="Draw Cut (Freehand)">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                  <path d="M3 11.5C2.5 8 5 3.5 9 3.5c3 0 4.5 2 4 4.5-.5 2.5-3 4.5-6 4.5-1.8 0-3.5-.5-4-1Z" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2.5 1.8"/>
                </svg>
                Draw Cut
              </button>
            </div>
          </div>
          <div class="sc-toolbar-right">
            <button class="sc-dl-btn" type="button" disabled>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
                <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M5 20h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
              </svg>
              Download All (.zip)
            </button>
            <div class="sc-tbtn-sep"></div>
            <button class="sc-tbtn sc-zoom-out" title="Zoom out" type="button">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                <circle cx="11" cy="11" r="8" stroke="currentColor" stroke-width="1.8"/>
                <line x1="8" y1="11" x2="14" y2="11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <line x1="21" y1="21" x2="16.65" y2="16.65" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </button>
            <span class="sc-zoom-label">—</span>
            <button class="sc-tbtn sc-zoom-in" title="Zoom in" type="button">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                <circle cx="11" cy="11" r="8" stroke="currentColor" stroke-width="1.8"/>
                <line x1="11" y1="8" x2="11" y2="14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <line x1="8" y1="11" x2="14" y2="11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <line x1="21" y1="21" x2="16.65" y2="16.65" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </button>
            <button class="sc-tbtn sc-zoom-fit" title="Fit to window" type="button">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                <path d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
            <div class="sc-tbtn-sep"></div>
            <button class="sc-tbtn sc-clear-btn" title="Clear session" type="button">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                <polyline points="3 6 5 6 21 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M19 6l-1 14H6L5 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M10 11v6M14 11v6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </button>
          </div>
        </div>

        <div class="sc-canvas-scroll">
          <!-- Loading spinner shown while uploading -->
          <div class="sc-spinner-wrap">
            <div class="sc-spinner"></div>
            <span class="sc-spinner-text">Uploading image…</span>
          </div>
          <!-- Image frame (hidden until image loads) -->
          <div class="sc-frame-wrap sc-hidden">
            <div class="sc-frame">
              <img class="sc-source-img" alt="Source" draggable="false"/>
              <div class="sc-selection sc-hidden"></div>
              <svg class="sc-lasso-svg sc-hidden" aria-hidden="true">
                <path class="sc-lasso-fill"></path>
                <path class="sc-lasso-stroke"></path>
                <circle class="sc-lasso-start" r="3.5"></circle>
              </svg>
            </div>
          </div>
        </div>

        <div class="sc-statusbar">
          <span class="sc-status">Select an area to crop</span>
        </div>
      </div>

      <!-- ── Asset sidebar ── -->
      <div class="sc-sidebar">
        <div class="sc-sidebar-head">
          <span class="sc-sidebar-title">Assets</span>
          <span class="sc-asset-count">0</span>
        </div>
        <ul class="sc-asset-list"></ul>
        <div class="sc-asset-empty">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" opacity="0.35">
            <rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="1.4"/>
            <path d="M9 9l6 6M15 9l-6 6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
          <span>No assets yet.<br>Drag on the image to crop.</span>
        </div>
      </div>
    </div>

    <!-- Full-screen preview modal -->
    <div class="sc-modal sc-hidden">
      <div class="sc-modal-box">
        <button class="sc-modal-close" type="button" aria-label="Close">&#x2715;</button>
        <img class="sc-modal-img" alt="Asset preview" draggable="false"/>
        <span class="sc-modal-cap"></span>
      </div>
    </div>
  `;

  exploreSection.innerHTML = '';
  exploreSection.appendChild(_workspace);

  // Wire DOM refs
  _frame       = _workspace.querySelector('.sc-frame');
  _img         = _workspace.querySelector('.sc-source-img');
  _selection   = _workspace.querySelector('.sc-selection');
  _lassoSvg    = _workspace.querySelector('.sc-lasso-svg');
  _lassoFill   = _workspace.querySelector('.sc-lasso-fill');
  _lassoStroke = _workspace.querySelector('.sc-lasso-stroke');
  _lassoStart  = _workspace.querySelector('.sc-lasso-start');
  _assetList   = _workspace.querySelector('.sc-asset-list');
  _assetEmpty  = _workspace.querySelector('.sc-asset-empty');
  _countEl     = _workspace.querySelector('.sc-asset-count');
  _statusEl    = _workspace.querySelector('.sc-status');
  _zoomLabel   = _workspace.querySelector('.sc-zoom-label');
  _dlBtn       = _workspace.querySelector('.sc-dl-btn');
  _modal       = _workspace.querySelector('.sc-modal');
  _modalImg    = _workspace.querySelector('.sc-modal-img');
  _modalCap    = _workspace.querySelector('.sc-modal-cap');

  // Wire toolbar
  _workspace.querySelectorAll('.sc-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => _setMode(btn.dataset.mode));
  });
  _workspace.querySelector('.sc-zoom-in').addEventListener('click', () => _zoomBy(1.25));
  _workspace.querySelector('.sc-zoom-out').addEventListener('click', () => _zoomBy(0.8));
  _workspace.querySelector('.sc-zoom-fit').addEventListener('click', () => _fit());
  _workspace.querySelector('.sc-clear-btn').addEventListener('click', () => _clearSession());
  _dlBtn.addEventListener('click', () => _downloadZip());

  // Wire modal
  _workspace.querySelector('.sc-modal-close').addEventListener('click', _closeModal);
  _modal.addEventListener('click', (e) => { if (e.target === _modal) _closeModal(); });

  // Wire image events
  _img.addEventListener('load', _onImageLoad);
  _img.addEventListener('error', () => {
    if (_dzObjectUrl && _img && _img.src !== _dzObjectUrl) {
      _img.src = _dzObjectUrl;
      return;
    }
    _hideSpinner();
    _imageReady = false;
    _setStatus('Image could not be displayed.', true);
  });
  _img.addEventListener('dragstart', (e) => e.preventDefault());

  // Observe canvas container size so fit-to-window recovers if layout settles after load
  const scrollEl = _workspace.querySelector('.sc-canvas-scroll');
  if (scrollEl && typeof ResizeObserver === 'function') {
    _resizeObs = new ResizeObserver(() => {
      if (_imageReady && _zoomMode === 'fit') _fit();
    });
    _resizeObs.observe(scrollEl);
  }

  // Wire pointer drag-to-select on the frame
  _frame.addEventListener('pointerdown', _onPointerDown);
  _frame.addEventListener('pointermove', _onPointerMove);
  _frame.addEventListener('pointerup',   _onPointerUp);
  _frame.addEventListener('pointercancel', _onPointerCancel);

  // Global keyboard / resize
  window.addEventListener('keydown', _onKeyDown);
  window.addEventListener('resize',  _onResize);

  _renderAssets();
}

function _removeWorkspace() {
  if (_resizeObs) { _resizeObs.disconnect(); _resizeObs = null; }
  if (!_workspace) return;
  window.removeEventListener('keydown', _onKeyDown);
  window.removeEventListener('resize',  _onResize);
  _workspace.remove();
  _workspace = null;
  _frame = _img = _selection = _lassoSvg = _lassoFill = _lassoStroke = _lassoStart = _assetList = _assetEmpty = null;
  _countEl = _statusEl = _zoomLabel = _dlBtn = _modal = _modalImg = _modalCap = null;
}

function _hideSpinner() {
  if (!_workspace) return;
  const sw = _workspace.querySelector('.sc-spinner-wrap');
  const fw = _workspace.querySelector('.sc-frame-wrap');
  if (sw) sw.style.display = 'none';
  if (fw) fw.classList.remove('sc-hidden');
}

// ─────────────────────────────────────────────────────────────────────────────
// Image load & zoom
// ─────────────────────────────────────────────────────────────────────────────

function _onImageLoad() {
  if (!_img || !_img.naturalWidth || !_img.naturalHeight) return;
  _hideSpinner();
  if (!_naturalW || !_naturalH) {
    _naturalW = _img.naturalWidth;
    _naturalH = _img.naturalHeight;
  } else if (_img.naturalWidth !== _naturalW || _img.naturalHeight !== _naturalH) {
    _naturalW = _img.naturalWidth;
    _naturalH = _img.naturalHeight;
  }
  _imageReady = true;
  _zoomMode = 'fit';
  _fit();
  requestAnimationFrame(_fit);
}

function _fit() {
  if (!_workspace || !_naturalW) return;
  const scroll = _workspace.querySelector('.sc-canvas-scroll');
  if (!scroll) return;
  const avW = scroll.clientWidth - 32;
  if (avW < 40) return;
  _zoom = Math.min(avW / _naturalW, 4);
  _zoom = Math.max(_zoom, 0.05);
  _zoomMode = 'fit';
  _applyZoom();
}

function _zoomBy(factor) {
  if (!_imageReady) return;
  _zoomMode = 'manual';
  _zoom = Math.min(8, Math.max(0.05, _zoom * factor));
  _applyZoom();
}

function _applyZoom() {
  if (!_frame || !_naturalW) return;
  _frame.style.width  = `${Math.round(_naturalW * _zoom)}px`;
  _frame.style.height = `${Math.round(_naturalH * _zoom)}px`;
  if (_img) {
    _img.style.imageRendering = _zoom > 1.5 ? 'pixelated' : '';
  }
  if (_zoomLabel) _zoomLabel.textContent = `${Math.round(_zoom * 100)}%`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Mode switching & Drag/Draw-to-select
// ─────────────────────────────────────────────────────────────────────────────

function _setMode(mode) {
  if (mode !== 'rectangular-crop' && mode !== 'draw-cut') return;
  _mode = mode;
  _dragging = false;
  _drawPoints = [];
  _hideSelection();
  _hideLasso();
  if (_workspace) {
    _workspace.querySelectorAll('.sc-mode-btn').forEach((btn) => {
      btn.classList.toggle('sc-mode-btn--active', btn.dataset.mode === mode);
    });
  }
  if (_imageReady) {
    _setStatus(
      mode === 'draw-cut'
        ? 'Draw a closed boundary around an asset to cut.'
        : 'Drag a rectangle over an area to crop.'
    );
  }
}

function _clientToFrame(cx, cy, r) {
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return {
    x: cl(cx, r.left, r.right)  - r.left,
    y: cl(cy, r.top,  r.bottom) - r.top,
  };
}

function _onPointerDown(e) {
  if (!_imageReady || _busy || e.button !== 0) return;
  e.preventDefault();
  _dragging = true;
  try { _frame.setPointerCapture(e.pointerId); } catch (_) {}

  if (_mode === 'draw-cut') {
    const r = _frame.getBoundingClientRect();
    _drawPoints = [_clientToFrame(e.clientX, e.clientY, r)];
    _renderLasso();
    _setStatus('Draw around the asset and release to cut. Press Esc to cancel.');
    return;
  }

  _startClient = { x: e.clientX, y: e.clientY };
  _updateSelection(e.clientX, e.clientY);
  _setStatus('Release to crop. Press Esc to cancel.');
}

function _onPointerMove(e) {
  if (!_dragging) return;
  if (_mode === 'draw-cut') {
    const r = _frame.getBoundingClientRect();
    const pt = _clientToFrame(e.clientX, e.clientY, r);
    const last = _drawPoints[_drawPoints.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
      _drawPoints.push(pt);
      _renderLasso();
    }
    return;
  }
  _updateSelection(e.clientX, e.clientY);
}

function _onPointerUp(e) {
  if (!_dragging) return;
  _dragging = false;
  const r = _frame.getBoundingClientRect();

  if (_mode === 'draw-cut') {
    const pt = _clientToFrame(e.clientX, e.clientY, r);
    const last = _drawPoints[_drawPoints.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1) {
      _drawPoints.push(pt);
    }
    const pts = _drawPoints.slice();
    _drawPoints = [];
    _hideLasso();

    const srcPts = _drawPointsToSource(pts, r);
    if (!_isValidClosedDraw(srcPts)) {
      _setStatus('Draw a closed boundary around an asset to cut (single lines are ignored).', true);
      return;
    }
    _extract({ mode: 'draw-cut', points: srcPts });
    return;
  }

  const srcRect = _selectionToSource(_startClient.x, _startClient.y, e.clientX, e.clientY, r);
  _hideSelection();
  if (srcRect.width < MIN_CROP_PX || srcRect.height < MIN_CROP_PX) {
    _setStatus('Selection is too small. Drag a larger rectangle.', true);
    return;
  }
  _extract({ mode: 'rectangular-crop', ...srcRect });
}

function _onPointerCancel() {
  if (!_dragging) return;
  _dragging = false;
  _drawPoints = [];
  _hideSelection();
  _hideLasso();
  _setStatus('Selection cancelled.');
}

function _smoothSvgPath(pts, close = false) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = ((pts[i].x + pts[i + 1].x) * 0.5).toFixed(1);
    const my = ((pts[i].y + pts[i + 1].y) * 0.5).toFixed(1);
    d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${mx} ${my}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  if (close) d += ' Z';
  return d;
}

function _renderLasso() {
  if (!_lassoSvg || !_lassoFill || !_lassoStroke || !_drawPoints.length) return;
  _lassoSvg.classList.remove('sc-hidden');
  _lassoStroke.setAttribute('d', _smoothSvgPath(_drawPoints, false));
  _lassoFill.setAttribute('d', _drawPoints.length >= 3 ? _smoothSvgPath(_drawPoints, true) : '');
  if (_lassoStart) {
    _lassoStart.setAttribute('cx', _drawPoints[0].x.toFixed(1));
    _lassoStart.setAttribute('cy', _drawPoints[0].y.toFixed(1));
  }
}

function _hideLasso() {
  if (_lassoSvg) _lassoSvg.classList.add('sc-hidden');
  if (_lassoFill) _lassoFill.removeAttribute('d');
  if (_lassoStroke) _lassoStroke.removeAttribute('d');
}

function _drawPointsToSource(pts, r) {
  if (!r.width || !r.height) return [];
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return pts.map((p) => ({
    x: cl((p.x / r.width) * _naturalW, 0, _naturalW),
    y: cl((p.y / r.height) * _naturalH, 0, _naturalH),
  }));
}

function _isValidClosedDraw(pts) {
  if (!pts || pts.length < 4) return false;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let area2 = 0;
  let perim = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (a.x < minX) minX = a.x;
    if (a.y < minY) minY = a.y;
    if (a.x > maxX) maxX = a.x;
    if (a.y > maxY) maxY = a.y;
    area2 += a.x * b.y - b.x * a.y;
    perim += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const area = Math.abs(area2) * 0.5;
  if (w < MIN_CROP_PX || h < MIN_CROP_PX || area < 64 || perim <= 0) return false;
  // Guard against accidental straight/back-and-forth lines with near-zero enclosed width
  const avgThickness = (2 * area) / perim;
  return avgThickness >= 3;
}

function _updateSelection(cx, cy) {
  if (!_frame || !_selection || !_startClient) return;
  const r = _frame.getBoundingClientRect();
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const x1 = cl(_startClient.x, r.left, r.right)  - r.left;
  const y1 = cl(_startClient.y, r.top,  r.bottom) - r.top;
  const x2 = cl(cx,             r.left, r.right)  - r.left;
  const y2 = cl(cy,             r.top,  r.bottom) - r.top;
  _selection.classList.remove('sc-hidden');
  _selection.style.left   = `${Math.min(x1, x2)}px`;
  _selection.style.top    = `${Math.min(y1, y2)}px`;
  _selection.style.width  = `${Math.abs(x2 - x1)}px`;
  _selection.style.height = `${Math.abs(y2 - y1)}px`;
}

function _hideSelection() {
  if (_selection) _selection.classList.add('sc-hidden');
}

function _selectionToSource(cx1, cy1, cx2, cy2, ir) {
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rX1 = (cx1 - ir.left) / ir.width;
  const rY1 = (cy1 - ir.top)  / ir.height;
  const rX2 = (cx2 - ir.left) / ir.width;
  const rY2 = (cy2 - ir.top)  / ir.height;
  const left   = Math.floor(Math.min(rX1, rX2) * _naturalW);
  const top    = Math.floor(Math.min(rY1, rY2) * _naturalH);
  const right  = Math.ceil( Math.max(rX1, rX2) * _naturalW);
  const bottom = Math.ceil( Math.max(rY1, rY2) * _naturalH);
  return {
    x:      cl(left,   0, _naturalW),
    y:      cl(top,    0, _naturalH),
    width:  cl(right,  0, _naturalW) - cl(left,  0, _naturalW),
    height: cl(bottom, 0, _naturalH) - cl(top,   0, _naturalH),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Extract
// ─────────────────────────────────────────────────────────────────────────────

async function _extract(payload) {
  if (_busy || !_sessionId) return;
  _setBusy(true);
  _setStatus('Cropping…');
  try {
    const res = await fetch(`${_backend()}/api/slice-cutter/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: _sessionId, ...payload }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      _setStatus((data.detail && data.detail.error) || `Error ${res.status}`, true);
      return;
    }
    const blob = await res.blob();
    const asset = {
      id:       res.headers.get('X-Asset-Id'),
      width:    Number(res.headers.get('X-Asset-Width')),
      height:   Number(res.headers.get('X-Asset-Height')),
      method:   res.headers.get('X-Asset-Method'),
      filename: res.headers.get('X-Asset-Filename'),
      sequence: Number(res.headers.get('X-Asset-Sequence')),
      blob,
      url: URL.createObjectURL(blob),
    };
    _assets = _withFilenames([..._assets, asset]);
    _setStatus(`Added ${asset.filename} (${asset.width}×${asset.height}).`);
    _renderAssets(true);
  } catch (err) {
    _setStatus(err.message || 'Extraction failed.', true);
  } finally {
    _setBusy(false);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Asset management & rendering
// ─────────────────────────────────────────────────────────────────────────────

function _withFilenames(list) {
  return list
    .slice()
    .sort((a, b) => a.sequence - b.sequence)
    .map((a, i) => ({ ...a, filename: `asset-${String(i + 1).padStart(3, '0')}.png` }));
}

function _renderAssets(scrollToLatest = false) {
  if (!_assetList) return;
  const count = _assets.length;
  if (_countEl) _countEl.textContent = count;
  if (_assetEmpty) _assetEmpty.style.display = count === 0 ? 'flex' : 'none';
  if (_dlBtn)  _dlBtn.disabled = count === 0 || _busy;

  _assetList.innerHTML = '';
  _assets.forEach((asset) => {
    const li = document.createElement('li');
    li.className = 'sc-asset-item';
    li.innerHTML = `
      <button class="sc-asset-thumb" type="button" title="Preview ${_esc(asset.filename)}">
        <div class="sc-asset-img-wrap">
          <img src="${_esc(asset.url)}" alt="${_esc(asset.filename)}" draggable="false"/>
        </div>
        <span class="sc-asset-info">
          <span class="sc-asset-name">${_esc(asset.filename)}</span>
          <span class="sc-asset-dims">${asset.width}×${asset.height}</span>
        </span>
      </button>
      <button class="sc-asset-del" type="button" title="Delete" aria-label="Delete ${_esc(asset.filename)}">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none">
          <line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="6"  y1="6" x2="18" y2="18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
        </svg>
      </button>`;
    li.querySelector('.sc-asset-thumb').addEventListener('click', () => _openModal(asset));
    li.querySelector('.sc-asset-del').addEventListener('click', () => _deleteAsset(asset));
    _assetList.appendChild(li);
  });
  if (scrollToLatest && count > 0) {
    requestAnimationFrame(() => {
      if (_assetList) _assetList.scrollTop = _assetList.scrollHeight;
    });
  }
}

async function _deleteAsset(asset) {
  if (_busy) return;
  try {
    if (_sessionId) {
      await fetch(`${_backend()}/api/slice-cutter/sessions/${_sessionId}/assets/${asset.id}`, { method: 'DELETE' });
    }
    URL.revokeObjectURL(asset.url);
    _assets = _withFilenames(_assets.filter((a) => a.id !== asset.id));
    _setStatus(`Deleted ${asset.filename}.`);
    _renderAssets();
  } catch (err) {
    _setStatus(err.message || 'Could not delete asset.', true);
  }
}

async function _downloadZip() {
  if (_busy || !_sessionId || !_assets.length) return;
  _setBusy(true);
  _setStatus('Preparing ZIP…');

  const zone = document.getElementById('drop-zone');
  const mainContent = document.getElementById('main-content');
  if (mainContent) mainContent.scrollTo({ top: 0, behavior: 'smooth' });
  if (zone) showProgress(zone, 55, SLICE_COLOR, 'Preparing ZIP…', 'slice-cutter');

  try {
    const res = await fetch(`${_backend()}/api/slice-cutter/sessions/${_sessionId}/export`);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error((data.detail && data.detail.error) || 'Could not create ZIP.');
    }
    const blob = await res.blob();

    const prev = _sessionId;
    _sessionId = null;
    _clearAssetUrls();
    if (prev) _deleteSession(prev);
    clearToolFileState('slice-cutter');
    removeSliceCutterPanel();
    restoreCustomToolsCard('slice-cutter');

    const zipFilename = `${_sourceStem || 'slice-cutter'}_assets.zip`;
    if (zone) {
      const onReset = () => {
        clearToolFileState('slice-cutter');
        const tool = getActiveTool();
        if (tool) setActiveTool({ ...tool });
        restoreCustomToolsCard('slice-cutter');
      };
      showDownloadBlobCard(zone, blob, zipFilename, SLICE_COLOR, onReset, 'slice-cutter');
    }
  } catch (err) {
    if (zone) {
      resetZoneContent(zone);
      const tool = getActiveTool();
      if (tool) setActiveTool({ ...tool });
    }
    _setStatus(err.message || 'ZIP download failed.', true);
    pushNotification({ type: 'error', message: 'Export failed', detail: err.message });
  } finally {
    _setBusy(false);
  }
}

async function _clearSession() {
  if (_busy) return;
  if (_assets.length && !window.confirm('Clear the current image and all extracted assets?')) return;
  const prev = _sessionId;
  _sessionId = null;
  _clearAssetUrls();
  if (prev) _deleteSession(prev);
  clearToolFileState('slice-cutter');
  removeSliceCutterPanel();
  restoreCustomToolsCard('slice-cutter');
  const tool = getActiveTool();
  if (tool) setActiveTool({ ...tool });
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal
// ─────────────────────────────────────────────────────────────────────────────

function _openModal(asset) {
  if (!_modal) return;
  _modalImg.src = asset.url;
  _modalCap.textContent = `${asset.filename} · ${asset.width}×${asset.height}`;
  _modal.classList.remove('sc-hidden');
  _previewOpen = true;
}

function _closeModal() {
  if (!_modal) return;
  _modal.classList.add('sc-hidden');
  if (_modalImg) _modalImg.removeAttribute('src');
  _previewOpen = false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Window events
// ─────────────────────────────────────────────────────────────────────────────

function _onKeyDown(e) {
  if (e.key !== 'Escape') return;
  if (_previewOpen) { _closeModal(); return; }
  if (_dragging) { _dragging = false; _drawPoints = []; _hideSelection(); _hideLasso(); _setStatus('Selection cancelled.'); }
}

function _onResize() {
  if (_zoomMode === 'fit') _fit();
}

// ─────────────────────────────────────────────────────────────────────────────
// Utilities
// ─────────────────────────────────────────────────────────────────────────────

function _acceptedFile(file) {
  if (!file) return false;
  const t = (file.type || '').toLowerCase();
  if (t === 'image/png' || t === 'image/jpeg' || t === 'image/webp') return true;
  return /\.(png|jpe?g|webp)$/i.test(file.name || '');
}

function _setBusy(value) {
  _busy = value;
  if (_frame) _frame.style.cursor = value ? 'wait' : 'crosshair';
  if (_dlBtn) _dlBtn.disabled = value || _assets.length === 0;
}

function _setStatus(msg, isError = false) {
  if (!_statusEl) return;
  _statusEl.textContent = msg || '';
  _statusEl.classList.toggle('sc-status--error', isError);
}

function _clearAssetUrls() {
  _assets.forEach((a) => { if (a.url) URL.revokeObjectURL(a.url); });
  _assets = [];
}

function _resetState() {
  _sessionId   = null;
  _assets      = [];
  _busy        = false;
  _zoom        = 1;
  _zoomMode    = 'fit';
  _naturalW    = 0;
  _naturalH    = 0;
  _imageReady  = false;
  _dragging    = false;
  _startClient = null;
  _mode        = 'rectangular-crop';
  _drawPoints  = [];
  _previewOpen = false;
}

function _fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function _fileExt(name) {
  const dot = (name || '').lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

function _esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
