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
import { showConfirmModal }           from '../../shared/confirmModal.js';

const _backend    = () => window.TOOLCEO_BACKEND_URL || 'http://127.0.0.1:8765';
const SLICE_COLOR   = '#C49A6C';
const MIN_CROP_PX   = 4;
const MAX_ZOOM      = 32;
const MAX_FRAME_DIM = 32768;

// ── module state ──────────────────────────────────────────────────────────────
let _sessionId   = null;
let _assets      = [];
let _busy        = false;
let _zoom        = 1;
let _minZoom     = 0.05;
let _zoomMode    = 'fit';
let _naturalW    = 0;
let _naturalH    = 0;
let _imageReady  = false;
let _dragging    = false;
let _panning     = false;
let _spaceDown   = false;
let _panStart    = null;
let _startClient = null;
let _mode        = 'rectangular-crop'; // 'rectangular-crop' | 'draw-cut'
let _drawPoints  = [];
let _previewOpen = false;
let _dzObjectUrl = null;   // object URL used in the drop-zone preview card
let _sourceStem  = 'slice-cutter';

// DOM refs — slice cutter workspace (in explore-section)
let _workspace   = null;
let _scrollEl    = null;
let _frameWrap   = null;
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
let _zoomLabel   = null;
let _zoomInBtn   = null;
let _zoomOutBtn  = null;
let _dlBtn       = null;
let _modal       = null;
let _modalImg    = null;
let _modalCap    = null;
let _resizeObs   = null;

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

export async function handleSliceCutterFilePicked(file) {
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
    const ok = await showConfirmModal({
      title: 'Replace Image',
      message: 'Replace the current image and clear all extracted assets?',
      detail: 'Loading a new image will discard your unsaved cuts from this session.',
      confirmLabel: 'Replace',
      accentColor: SLICE_COLOR,
    });
    if (!ok) return;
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

async function _waitForBackendReady(maxWaitMs = 30000) {
  try {
    await window.toolceo?.ensureQuickLaunchBackend?.();
  } catch (_) {}
  const started = Date.now();
  while (Date.now() - started < maxWaitMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(`${_backend()}/health`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      if (res.ok) return true;
    } catch (_) {
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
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
    const ready = await _waitForBackendReady();
    if (!ready) {
      throw new Error('Conversion engine is still starting up. Please try again.');
    }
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

    _img.src = `${_backend()}/api/slice-cutter/sessions/${_sessionId}/source?t=${Date.now()}`;
    if (_img.complete && _img.naturalWidth > 0) {
      _onImageLoad();
    }
  } catch (err) {
    _hideSpinner();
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
            <button class="sc-tbtn sc-zoom-out" title="Zoom out (-)" type="button">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                <circle cx="11" cy="11" r="8" stroke="currentColor" stroke-width="1.8"/>
                <line x1="8" y1="11" x2="14" y2="11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <line x1="21" y1="21" x2="16.65" y2="16.65" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </button>
            <button class="sc-zoom-label" type="button" title="Reset zoom to 100% (1)">—</button>
            <button class="sc-tbtn sc-zoom-in" title="Zoom in (+)" type="button">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                <circle cx="11" cy="11" r="8" stroke="currentColor" stroke-width="1.8"/>
                <line x1="11" y1="8" x2="11" y2="14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <line x1="8" y1="11" x2="14" y2="11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <line x1="21" y1="21" x2="16.65" y2="16.65" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </button>
            <button class="sc-tbtn sc-zoom-fit" title="Fit to window (0)" type="button">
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
      </div>

      <!-- ── Asset sidebar ── -->
      <div class="sc-sidebar">
        <div class="sc-sidebar-head">
          <div class="sc-sidebar-title-wrap">
            <svg class="sc-sidebar-icon" width="14" height="14" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.7"/>
              <rect x="13" y="3" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.7"/>
              <rect x="3" y="13" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.7"/>
              <rect x="13" y="13" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.7"/>
            </svg>
            <span class="sc-sidebar-title">Assets</span>
          </div>
          <span class="sc-asset-count">0</span>
        </div>
        <ul class="sc-asset-list"></ul>
        <div class="sc-asset-empty">
          <div class="sc-asset-empty-badge">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path d="M6 2v4M2 6h4M18 22v-4M22 18h-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              <rect x="6" y="6" width="12" height="12" rx="1.5" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2"/>
            </svg>
          </div>
          <span class="sc-asset-empty-title">No assets yet</span>
          <span class="sc-asset-empty-sub">Drag on the canvas to crop, or switch to Draw Cut for freehand.</span>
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
  _scrollEl    = _workspace.querySelector('.sc-canvas-scroll');
  _frameWrap   = _workspace.querySelector('.sc-frame-wrap');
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
  _zoomLabel   = _workspace.querySelector('.sc-zoom-label');
  _zoomInBtn   = _workspace.querySelector('.sc-zoom-in');
  _zoomOutBtn  = _workspace.querySelector('.sc-zoom-out');
  _dlBtn       = _workspace.querySelector('.sc-dl-btn');
  _modal       = _workspace.querySelector('.sc-modal');
  _modalImg    = _workspace.querySelector('.sc-modal-img');
  _modalCap    = _workspace.querySelector('.sc-modal-cap');

  // Wire toolbar
  _workspace.querySelectorAll('.sc-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => _setMode(btn.dataset.mode));
  });
  _zoomInBtn.addEventListener('click', () => _zoomBy(1.25));
  _zoomOutBtn.addEventListener('click', () => _zoomBy(0.8));
  _zoomLabel.addEventListener('click', () => {
    if (_imageReady) { _zoomMode = 'manual'; _zoomTo(Math.max(_minZoom, 1)); }
  });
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
    pushNotification({ type: 'error', message: 'Image could not be displayed.' });
  });
  _img.addEventListener('dragstart', (e) => e.preventDefault());

  // Observe canvas container size so fit-to-window recovers if layout settles after load
  if (_scrollEl && typeof ResizeObserver === 'function') {
    _resizeObs = new ResizeObserver(() => {
      if (_imageReady && _zoomMode === 'fit') _fit();
    });
    _resizeObs.observe(_scrollEl);
  }

  // Wire Ctrl/Cmd+Wheel zoom and middle-mouse / Space+drag panning on canvas scroll area
  if (_scrollEl) {
    _scrollEl.addEventListener('wheel', _onCanvasWheel, { passive: false });
    _scrollEl.addEventListener('pointerdown', _onCanvasPointerDown);
    _scrollEl.addEventListener('pointermove', _onCanvasPointerMove);
    _scrollEl.addEventListener('pointerup', _onCanvasPointerUp);
    _scrollEl.addEventListener('pointercancel', _onCanvasPointerUp);
  }

  // Wire pointer drag-to-select on the frame
  _frame.addEventListener('pointerdown', _onPointerDown);
  _frame.addEventListener('pointermove', _onPointerMove);
  _frame.addEventListener('pointerup',   _onPointerUp);
  _frame.addEventListener('pointercancel', _onPointerCancel);

  // Global keyboard / resize
  window.addEventListener('keydown', _onKeyDown);
  window.addEventListener('keyup',   _onKeyUp);
  window.addEventListener('resize',  _onResize);

  _renderAssets();
}

function _removeWorkspace() {
  if (_resizeObs) { _resizeObs.disconnect(); _resizeObs = null; }
  if (!_workspace) return;
  window.removeEventListener('keydown', _onKeyDown);
  window.removeEventListener('keyup',   _onKeyUp);
  window.removeEventListener('resize',  _onResize);
  _workspace.remove();
  _workspace = _scrollEl = null;
  _frameWrap = _frame = _img = _selection = _lassoSvg = _lassoFill = _lassoStroke = _lassoStart = _assetList = _assetEmpty = null;
  _countEl = _zoomLabel = _zoomInBtn = _zoomOutBtn = _dlBtn = _modal = _modalImg = _modalCap = null;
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

function _maxZoom() {
  if (!_naturalW || !_naturalH) return MAX_ZOOM;
  const dimCap = MAX_FRAME_DIM / Math.max(_naturalW, _naturalH);
  return Math.max(_minZoom, Math.min(MAX_ZOOM, Math.max(8, dimCap)));
}

function _fit() {
  if (!_workspace || !_naturalW || !_scrollEl) return;
  const avW = _scrollEl.clientWidth;
  const avH = _scrollEl.clientHeight;
  if (avW < 40 || avH < 40) return;
  const fitZoom = Math.max(0.05, Math.min(avW / _naturalW, avH / _naturalH, 4));
  _minZoom  = fitZoom;
  _zoom     = fitZoom;
  _zoomMode = 'fit';
  _applyZoom();
  _scrollEl.scrollLeft = 0;
  _scrollEl.scrollTop  = 0;
}

function _zoomBy(factor, anchorX = null, anchorY = null) {
  if (!_imageReady) return;
  _zoomMode = 'manual';
  _zoomTo(_zoom * factor, anchorX, anchorY);
}

function _zoomTo(nextZoom, anchorX = null, anchorY = null) {
  if (!_imageReady || !_frame || !_frameWrap || !_scrollEl) return;
  const clamped = Math.min(_maxZoom(), Math.max(_minZoom, nextZoom));
  if (Math.abs(clamped - _zoom) < 0.0005) return;

  const sRect = _scrollEl.getBoundingClientRect();
  const fRect = _frame.getBoundingClientRect();
  const targetClientX = anchorX !== null ? anchorX : sRect.left + sRect.width / 2;
  const targetClientY = anchorY !== null ? anchorY : sRect.top  + sRect.height / 2;

  let ratioX = 0.5;
  let ratioY = 0.5;
  if (fRect.width > 0 && fRect.height > 0) {
    ratioX = (targetClientX - fRect.left) / fRect.width;
    ratioY = (targetClientY - fRect.top)  / fRect.height;
  }

  _zoom = clamped;
  if (Math.abs(_zoom - _minZoom) < 0.001) _zoomMode = 'fit';

  _applyZoom();

  const newW = Math.max(1, Math.round(_naturalW * _zoom));
  const newH = Math.max(1, Math.round(_naturalH * _zoom));
  const nextSRect = _scrollEl.getBoundingClientRect();
  _scrollEl.scrollLeft = Math.max(0, ratioX * newW - (targetClientX - nextSRect.left));
  _scrollEl.scrollTop  = Math.max(0, ratioY * newH - (targetClientY - nextSRect.top));
}

function _applyZoom() {
  if (!_frame || !_naturalW) return;
  const frameW = Math.max(1, Math.round(_naturalW * _zoom));
  const frameH = Math.max(1, Math.round(_naturalH * _zoom));
  if (_frameWrap) {
    _frameWrap.style.width  = `${frameW}px`;
    _frameWrap.style.height = `${frameH}px`;
  }
  _frame.style.width  = `${frameW}px`;
  _frame.style.height = `${frameH}px`;
  if (_img) {
    _img.style.imageRendering = _zoom > 1.5 ? 'pixelated' : '';
  }
  if (_zoomLabel) {
    const displayPct = Math.max(0, Math.round(((_zoom / (_minZoom || 1)) - 1) * 100));
    _zoomLabel.textContent = `${displayPct}%`;
  }
  if (_zoomOutBtn) _zoomOutBtn.disabled = _zoom <= _minZoom + 0.001;
  if (_zoomInBtn)  _zoomInBtn.disabled  = _zoom >= _maxZoom() - 0.001;
}

function _onCanvasWheel(e) {
  if (!_imageReady) return;
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    const clampedDelta = Math.max(-100, Math.min(100, e.deltaY));
    const factor = Math.exp(-clampedDelta * 0.0025);
    _zoomBy(factor, e.clientX, e.clientY);
  }
}

function _onCanvasPointerDown(e) {
  if (!_imageReady || !_scrollEl) return;
  const isPanGesture = e.button === 1 || (e.button === 0 && _spaceDown);
  if (!isPanGesture) return;
  e.preventDefault();
  e.stopPropagation();
  _panning = true;
  _panStart = {
    x: e.clientX,
    y: e.clientY,
    sl: _scrollEl.scrollLeft,
    st: _scrollEl.scrollTop,
  };
  _scrollEl.classList.add('sc-panning');
  try { _scrollEl.setPointerCapture(e.pointerId); } catch (_) {}
}

function _onCanvasPointerMove(e) {
  if (!_panning || !_panStart || !_scrollEl) return;
  _scrollEl.scrollLeft = _panStart.sl - (e.clientX - _panStart.x);
  _scrollEl.scrollTop  = _panStart.st - (e.clientY - _panStart.y);
}

function _onCanvasPointerUp(e) {
  if (!_panning) return;
  _panning = false;
  _panStart = null;
  if (_scrollEl) {
    _scrollEl.classList.remove('sc-panning');
    try { _scrollEl.releasePointerCapture(e.pointerId); } catch (_) {}
  }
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
}

function _clientToFrame(cx, cy, r) {
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return {
    x: cl(cx, r.left, r.right)  - r.left,
    y: cl(cy, r.top,  r.bottom) - r.top,
  };
}

function _onPointerDown(e) {
  if (!_imageReady || _busy || _spaceDown || _panning || e.button !== 0) return;
  e.preventDefault();
  _dragging = true;
  try { _frame.setPointerCapture(e.pointerId); } catch (_) {}

  if (_mode === 'draw-cut') {
    const r = _frame.getBoundingClientRect();
    _drawPoints = [_clientToFrame(e.clientX, e.clientY, r)];
    _renderLasso();
    return;
  }

  _startClient = { x: e.clientX, y: e.clientY };
  _updateSelection(e.clientX, e.clientY);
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
      return;
    }
    _extract({ mode: 'draw-cut', points: srcPts });
    return;
  }

  const srcRect = _selectionToSource(_startClient.x, _startClient.y, e.clientX, e.clientY, r);
  _hideSelection();
  if (srcRect.width < MIN_CROP_PX || srcRect.height < MIN_CROP_PX) {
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
  try {
    const res = await fetch(`${_backend()}/api/slice-cutter/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: _sessionId, ...payload }),
    });
    if (!res.ok) {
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
    _renderAssets(true);
  } catch (_) {
  } finally {
    _setBusy(false);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Asset management & rendering
// ─────────────────────────────────────────────────────────────────────────────

const _renameTimers   = new Map();
const _renameInflight = new Map();

function _normalizeAssetFilename(rawName, fallback) {
  const base = String(rawName || '').replace(/\\/g, '/').split('/').pop().trim();
  const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  if (!cleaned) return fallback;
  return /\.png$/i.test(cleaned) ? cleaned : `${cleaned}.png`;
}

function _persistAssetRename(asset) {
  if (!_sessionId || !asset || !asset.id) return Promise.resolve();
  const req = fetch(`${_backend()}/api/slice-cutter/sessions/${_sessionId}/assets/${asset.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: asset.filename }),
  })
    .catch(() => {})
    .finally(() => {
      if (_renameInflight.get(asset.id) === req) _renameInflight.delete(asset.id);
    });
  _renameInflight.set(asset.id, req);
  return req;
}

function _scheduleAssetRename(asset) {
  if (!asset || !asset.id) return;
  const prevTimer = _renameTimers.get(asset.id);
  if (prevTimer) clearTimeout(prevTimer);
  const timer = setTimeout(() => {
    _renameTimers.delete(asset.id);
    _persistAssetRename(asset);
  }, 250);
  _renameTimers.set(asset.id, timer);
}

async function _flushAssetRenames() {
  const pending = [];
  for (const [assetId, timer] of _renameTimers.entries()) {
    clearTimeout(timer);
    _renameTimers.delete(assetId);
    const asset = _assets.find((a) => a.id === assetId);
    if (asset) pending.push(_persistAssetRename(asset));
  }
  if (_renameInflight.size) {
    pending.push(..._renameInflight.values());
  }
  if (pending.length) await Promise.all(pending);
}

function _withFilenames(list) {
  return list
    .slice()
    .sort((a, b) => a.sequence - b.sequence)
    .map((a, i) => {
      const fallback = `asset-${String(i + 1).padStart(3, '0')}.png`;
      return {
        ...a,
        filename: a.customName ? _normalizeAssetFilename(a.customName, fallback) : fallback,
      };
    });
}

function _renderAssets(scrollToLatest = false) {
  if (!_assetList) return;
  const count = _assets.length;
  if (_countEl) _countEl.textContent = count;
  _assetList.style.display = count === 0 ? 'none' : 'flex';
  if (_assetEmpty) _assetEmpty.style.display = count === 0 ? 'flex' : 'none';
  if (_dlBtn)  _dlBtn.disabled = count === 0 || _busy;

  _assetList.innerHTML = '';
  _assets.forEach((asset, index) => {
    const fallback = `asset-${String(index + 1).padStart(3, '0')}.png`;
    const li = document.createElement('li');
    li.className = 'sc-asset-item';
    li.innerHTML = `
      <div class="sc-asset-main">
        <button class="sc-asset-thumb" type="button" title="Preview ${_esc(asset.filename)}">
          <div class="sc-asset-img-wrap">
            <img src="${_esc(asset.url)}" alt="${_esc(asset.filename)}" draggable="false"/>
          </div>
        </button>
        <div class="sc-asset-info">
          <input class="sc-asset-name-input" type="text" value="${_esc(asset.filename)}" title="Click to rename ${_esc(asset.filename)}" aria-label="Rename asset ${_esc(asset.filename)}" spellcheck="false"/>
          <span class="sc-asset-meta">
            <span class="sc-asset-dims">${asset.width}×${asset.height}</span>
          </span>
        </div>
      </div>
      <div class="sc-asset-actions">
        <button class="sc-asset-act sc-asset-dl" type="button" title="Download ${_esc(asset.filename)}" aria-label="Download ${_esc(asset.filename)}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
            <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M5 20h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </button>
        <button class="sc-asset-act sc-asset-del" type="button" title="Delete ${_esc(asset.filename)}" aria-label="Delete ${_esc(asset.filename)}">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none">
            <line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
            <line x1="6"  y1="6" x2="18" y2="18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
          </svg>
        </button>
      </div>`;

    const thumbBtn  = li.querySelector('.sc-asset-thumb');
    const thumbImg  = thumbBtn.querySelector('img');
    const nameInput = li.querySelector('.sc-asset-name-input');
    const dlBtn     = li.querySelector('.sc-asset-dl');
    const delBtn    = li.querySelector('.sc-asset-del');

    const syncLabels = () => {
      thumbBtn.title = `Preview ${asset.filename}`;
      thumbImg.alt = asset.filename;
      nameInput.title = `Click to rename ${asset.filename}`;
      nameInput.setAttribute('aria-label', `Rename asset ${asset.filename}`);
      dlBtn.title = `Download ${asset.filename}`;
      dlBtn.setAttribute('aria-label', `Download ${asset.filename}`);
      delBtn.title = `Delete ${asset.filename}`;
      delBtn.setAttribute('aria-label', `Delete ${asset.filename}`);
    };

    nameInput.addEventListener('input', () => {
      const raw = nameInput.value.trim();
      if (raw) {
        asset.customName = raw;
        asset.filename = _normalizeAssetFilename(raw, fallback);
      } else {
        asset.customName = null;
        asset.filename = fallback;
      }
      syncLabels();
      _scheduleAssetRename(asset);
    });

    nameInput.addEventListener('blur', () => {
      nameInput.value = asset.filename;
      const timer = _renameTimers.get(asset.id);
      if (timer) {
        clearTimeout(timer);
        _renameTimers.delete(asset.id);
        _persistAssetRename(asset);
      }
    });

    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        nameInput.blur();
      }
    });

    thumbBtn.addEventListener('click', () => _openModal(asset));
    dlBtn.addEventListener('click', () => _downloadSingleAsset(asset));
    delBtn.addEventListener('click', () => _deleteAsset(asset));
    _assetList.appendChild(li);
  });
  if (scrollToLatest && count > 0) {
    requestAnimationFrame(() => {
      if (_assetList) _assetList.scrollTop = _assetList.scrollHeight;
    });
  }
}

function _downloadSingleAsset(asset) {
  if (!asset || !asset.url) return;
  const a = document.createElement('a');
  a.href = asset.url;
  a.download = asset.filename || 'asset.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function _deleteAsset(asset) {
  if (_busy) return;
  try {
    const timer = _renameTimers.get(asset.id);
    if (timer) {
      clearTimeout(timer);
      _renameTimers.delete(asset.id);
    }
    if (_sessionId) {
      await fetch(`${_backend()}/api/slice-cutter/sessions/${_sessionId}/assets/${asset.id}`, { method: 'DELETE' });
    }
    URL.revokeObjectURL(asset.url);
    _assets = _withFilenames(_assets.filter((a) => a.id !== asset.id));
    _renderAssets();
  } catch (err) {
    pushNotification({ type: 'error', message: 'Could not delete asset', detail: err.message });
  }
}

async function _downloadZip() {
  if (_busy || !_sessionId || !_assets.length) return;
  _setBusy(true);

  const zone = document.getElementById('drop-zone');
  const mainContent = document.getElementById('main-content');
  if (mainContent) mainContent.scrollTo({ top: 0, behavior: 'smooth' });
  if (zone) showProgress(zone, 55, SLICE_COLOR, 'Preparing ZIP…', 'slice-cutter');

  try {
    await _flushAssetRenames();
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
    pushNotification({ type: 'error', message: 'Export failed', detail: err.message });
  } finally {
    _setBusy(false);
  }
}

async function _clearSession() {
  if (_busy) return;
  if (_assets.length) {
    const ok = await showConfirmModal({
      title: 'Clear Workspace',
      message: 'Clear the current image and all extracted assets?',
      detail: 'All unsaved cuts in this session will be permanently removed.',
      confirmLabel: 'Clear All',
      accentColor: SLICE_COLOR,
    });
    if (!ok) return;
  }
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
  const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
  if (tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable)) return;

  if (e.code === 'Space' && _imageReady && !_previewOpen) {
    if (!_spaceDown) {
      _spaceDown = true;
      if (_scrollEl) _scrollEl.classList.add('sc-space-pan');
    }
    e.preventDefault();
    return;
  }

  if (e.key === 'Escape') {
    if (_previewOpen) { _closeModal(); return; }
    if (_dragging) {
      _dragging = false;
      _drawPoints = [];
      _hideSelection();
      _hideLasso();
    }
    return;
  }

  if (!_imageReady || _previewOpen) return;
  if (e.key === '+' || e.key === '=') { e.preventDefault(); _zoomBy(1.25); }
  else if (e.key === '-' || e.key === '_') { e.preventDefault(); _zoomBy(0.8); }
  else if (e.key === '0') { e.preventDefault(); _fit(); }
  else if (e.key === '1') { e.preventDefault(); _zoomMode = 'manual'; _zoomTo(Math.max(_minZoom, 1)); }
}

function _onKeyUp(e) {
  if (e.code === 'Space') {
    _spaceDown = false;
    if (_scrollEl) _scrollEl.classList.remove('sc-space-pan');
  }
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

function _clearAssetUrls() {
  _assets.forEach((a) => { if (a.url) URL.revokeObjectURL(a.url); });
  _assets = [];
}

function _resetState() {
  _sessionId   = null;
  _assets      = [];
  _busy        = false;
  _zoom        = 1;
  _minZoom     = 0.05;
  _zoomMode    = 'fit';
  _naturalW    = 0;
  _naturalH    = 0;
  _imageReady  = false;
  _dragging    = false;
  _panning     = false;
  _spaceDown   = false;
  _panStart    = null;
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
