/**
 * tools/documents/pdf_tools/rotate/rotate.js
 *
 * Owns the Rotate Pages view swap, PDF.js thumbnail rendering, rotation state,
 * and frontend save request.
 */

import { pushNotification } from '../../../../scripts/notificationStore.js';
import { getActiveTool, setBgJob, getBgJob, syncBgJobBar, clearBgJob } from '../../../../scripts/toolstate.js';
import { showScanProgress, showProgress, updateProgress, showDownloadBlobCard, showError, resetZoneContent } from '../../../shared/progress.js';
import { buildConversionMeta } from '../../../../scripts/historyTracker.js';
import { ensurePdfJs, loadPdfDocument, yieldToMain } from '../../../shared/pdfRenderer.js';
import { closePdfPagePreview, openPdfPagePreview, isPreviewOpenFor } from '../../../shared/pdfPagePreview.js';
import { ScrollToStartButton } from '../../../shared/ScrollToStartButton.js';

const BACKEND = 'http://127.0.0.1:8765';
const THUMBNAIL_SCALE = 1.5; // High definition scale for crisp page previews

let _fileInput = null;
let _selectedFile = null;
let _pdfDoc = null;
let _rotations = [];
let _deletedPages = new Set();
let _renderToken = 0;
let _activeContainer = null;
let _loadingToolId = null;
let _scrollToStartBtn = null;

document.addEventListener('progress-cancelled', (event) => {
  if (!_loadingToolId || event.detail?.toolId !== _loadingToolId) return;
  _loadingToolId = null;
  if (_activeContainer) _closeViewer(_activeContainer);
});

function _escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _isPdfFile(file) {
  if (!file) return false;
  const name = (file.name || '').toLowerCase();
  return name.endsWith('.pdf') || file.type === 'application/pdf';
}

function _baseName(filename) {
  return String(filename || 'document').replace(/\.[^.]+$/, '');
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

function _showRotateDropzoneThumbnail(file, color, dataUri = null) {
  const zone = document.getElementById('drop-zone');
  if (!zone || !file) return;

  removeRotatePanel();

  const thumbContent = dataUri
    ? `<img class="dz-pdf-thumb-img" src="${dataUri}" alt="PDF preview" draggable="false" />`
    : _fallbackPdfIcon(color);

  const wrap = document.createElement('div');
  wrap.className = 'dz-pdf-thumb-wrap dz-rotate-thumb-wrap';
  wrap.innerHTML = `
    <div class="dz-pdf-thumb-card">
      <div class="dz-pdf-thumb-frame" style="border: 2px solid ${color}; box-shadow: 0 4px 18px rgba(0,0,0,0.45);">
        ${thumbContent}
      </div>
      <button class="dz-pdf-thumb-remove dz-rotate-thumb-remove" title="Remove file" style="--thumb-color:${color}" aria-label="Remove file">&#x2715;</button>
    </div>
    <span class="dz-pdf-thumb-name">${_escHtml(file.name)}</span>`;

  zone.classList.add('dz-has-thumb');
  zone.appendChild(wrap);

  wrap.querySelector('.dz-rotate-thumb-remove').addEventListener('click', (e) => {
    e.stopPropagation();
    if (_activeContainer) _closeViewer(_activeContainer);
    removeRotatePanel();
  });
}

export function removeRotatePanel() {
  const zone = document.getElementById('drop-zone');
  if (!zone) return;

  zone.querySelectorAll('.dz-rotate-thumb-wrap').forEach((thumb) => thumb.remove());
  if (!zone.querySelector('.dz-pdf-thumb-wrap, .dz-compress-thumb-wrap, .dz-encrypt-thumb-wrap, .dz-merge-thumb-strip')) {
    zone.classList.remove('dz-has-thumb');
  }
}

function _ensureFileInput() {
  if (_fileInput) return _fileInput;
  _fileInput = document.createElement('input');
  _fileInput.type = 'file';
  _fileInput.accept = '.pdf,application/pdf';
  _fileInput.style.display = 'none';
  document.body.appendChild(_fileInput);
  return _fileInput;
}

function _ensurePdfJs() {
  return ensurePdfJs();
}

function _fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function _downloadBase64Pdf(base64, filename) {
  if (window.toolceo && window.toolceo.saveFileAs) {
    const meta = buildConversionMeta({ outputFilename: filename });
    return window.toolceo.saveFileAs(filename, base64, meta);
  }

  const bytes = atob(base64);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    const slice = bytes.slice(i, i + 8192);
    const arr = new Uint8Array(slice.length);
    for (let j = 0; j < slice.length; j += 1) arr[j] = slice.charCodeAt(j);
    chunks.push(arr);
  }

  const blob = new Blob(chunks, { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return Promise.resolve(true);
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

  let viewer = target.querySelector('#rotate-viewer') || swap.querySelector('#rotate-viewer');

  if (!viewer) {
    viewer = document.createElement('div');
    viewer.id = 'rotate-viewer';
    viewer.className = 'rotate-viewer';
    viewer.innerHTML = `
      <div class="rotate-topbar">
        <div class="rotate-topbar-row">
          <div class="rotate-topbar-left">
            <button class="rotate-back-btn" type="button" title="Back to PDF tools" data-clear-tool-files>
              <span aria-hidden="true">&larr;</span>
              <span>Back</span>
            </button>
            <div class="rotate-file-meta">
              <div class="rotate-file-pill">
                <svg class="rotate-file-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4 1.5h5.5L13 5v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
                  <path d="M9.5 1.5V5H13" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
                </svg>
                <span class="rotate-file-name" title="No PDF selected">No PDF selected</span>
              </div>
              <span class="rotate-page-count">0 pages</span>
            </div>
          </div>
          <div class="rotate-actions">
            <button class="rotate-action-btn" type="button" data-rotate-all="left">Rotate All Left &#8634;</button>
            <button class="rotate-action-btn" type="button" data-rotate-all="right">Rotate All Right &#8635;</button>
            <button class="rotate-action-btn rotate-save-btn" type="button">Apply &amp; Save</button>
          </div>
        </div>
        <div class="rotate-search-row">
          <div class="rotate-search-wrap">
            <svg class="rotate-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none">
              <circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.3"/>
              <path d="M11 11L14 14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
            <input class="rotate-search-input" type="text" placeholder="Go to page (e.g. 5)..." aria-label="Go to page" />
            <button class="rotate-search-btn" type="button" title="Find page">Find</button>
          </div>
        </div>
      </div>
      <div class="rotate-grid" role="list"></div>`;
    swap.appendChild(viewer);

    viewer.querySelector('.rotate-back-btn').addEventListener('click', () => {
      _loadingToolId = null;
      _closeViewer(container);
      resetZoneContent(document.getElementById('drop-zone'));
    });
    viewer.querySelector('[data-rotate-all="left"]').addEventListener('click', () => _rotateAll(-90, viewer));
    viewer.querySelector('[data-rotate-all="right"]').addEventListener('click', () => _rotateAll(90, viewer));
    viewer.querySelector('.rotate-save-btn').addEventListener('click', () => _applyAndSave(viewer));

    // Page search functionality (instant calculation & scroll target card to top of pages window)
    const searchInput = viewer.querySelector('.rotate-search-input');
    const searchBtn   = viewer.querySelector('.rotate-search-btn');

    const performSearch = (doScroll = true) => {
      const grid = viewer.querySelector('.rotate-grid');
      if (!searchInput || !grid) return;

      const val = searchInput.value.trim();
      const cards = viewer.querySelectorAll('.rotate-page-card');

      if (!val) {
        cards.forEach((c) => c.classList.remove('rotate-card-highlight'));
        return;
      }

      const matchNum = val.match(/\d+/);
      if (!matchNum) {
        cards.forEach((c) => c.classList.remove('rotate-card-highlight'));
        return;
      }

      const targetPageNum = parseInt(matchNum[0], 10);
      const targetIndex = targetPageNum - 1;

      let targetCard = null;
      cards.forEach((card) => {
        const pIdx = parseInt(card.dataset.pageIndex, 10);
        if (pIdx === targetIndex) {
          card.classList.add('rotate-card-highlight');
          targetCard = card;
        } else {
          card.classList.remove('rotate-card-highlight');
        }
      });

      if (targetCard) {
        if (doScroll) {
          const cardRect = targetCard.getBoundingClientRect();
          const topbar = viewer.querySelector('.rotate-topbar');
          const topbarHeight = topbar ? topbar.offsetHeight : 80;

          // 1. Internal grid scroll fallback if grid container is scrollable
          if (grid.scrollHeight > grid.clientHeight + 10) {
            const gridRect = grid.getBoundingClientRect();
            const gridTargetScroll = grid.scrollTop + (cardRect.top - gridRect.top) - 16;
            grid.scrollTo({ top: Math.max(0, gridTargetScroll), behavior: 'smooth' });
          }

          // 2. Main page scroll (#main-content): position target card right below sticky topbar
          const mainContent = document.getElementById('main-content') || document.documentElement;
          if (mainContent) {
            const mainRect = mainContent.getBoundingClientRect();
            const mainTargetScroll = mainContent.scrollTop + (cardRect.top - mainRect.top) - topbarHeight - 16;
            mainContent.scrollTo({ top: Math.max(0, mainTargetScroll), behavior: 'smooth' });
          }
        }
      } else if (doScroll && cards.length > 0) {
        pushNotification({
          type: 'warning',
          message: 'Page Not Found',
          detail: `Page ${targetPageNum} is out of range (Total: ${cards.length} page${cards.length === 1 ? '' : 's'}).`,
        });
      }
    };

    if (searchInput) {
      searchInput.addEventListener('input', () => performSearch(true));
      searchInput.addEventListener('change', () => performSearch(true));
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          performSearch(true);
        }
      });
    }
    if (searchBtn) {
      searchBtn.addEventListener('click', (e) => {
        e.preventDefault();
        performSearch(true);
      });
    }
  }

  return { swap, cardView, viewer };
}

function _showViewer(container, token) {
  const { cardView, viewer } = _getSwapParts(container);
  if (!cardView || !viewer) return Promise.resolve();

  document.body.classList.add('has-rotate-viewer');
  cardView.style.opacity = '0';
  cardView.style.transform = 'translateY(8px)';
  return new Promise((resolve) => setTimeout(() => {
    if (token !== _renderToken) {
      resolve();
      return;
    }
    cardView.classList.add('rotate-hidden');
    viewer.classList.add('rotate-viewer--visible');

    const grid = viewer.querySelector('.rotate-grid');
    if (grid && !_scrollToStartBtn) {
      _scrollToStartBtn = new ScrollToStartButton(grid, {
        accentColor: '#00E5C0',
        scrollContainer: grid,
        rowsBeforeShowing: 3,
        debounceMs: 180,
      });
    } else if (_scrollToStartBtn) {
      _scrollToStartBtn.setAccentColor('#00E5C0');
      _scrollToStartBtn.resetInitialPosition();
      _scrollToStartBtn.setEnabled(true);
    }

    resolve();
  }, 300));
}

function _closeViewer(container) {
  const { cardView, viewer } = _getSwapParts(container);
  if (!cardView || !viewer) return;

  _loadingToolId = null;
  document.body.classList.remove('has-rotate-viewer');
  closePdfPagePreview(true);
  _renderToken += 1;
  _selectedFile = null;
  _pdfDoc = null;
  _rotations = [];
  _deletedPages.clear();
  _scrollToStartBtn?.destroy();
  _scrollToStartBtn = null;
  removeRotatePanel();

  viewer.classList.remove('rotate-viewer--visible');
  cardView.classList.remove('rotate-hidden');
  requestAnimationFrame(() => {
    cardView.style.opacity = '1';
    cardView.style.transform = 'translateY(0)';
  });
}

function _showLoading(viewer, file) {
  const fileName = viewer.querySelector('.rotate-file-name');
  fileName.textContent = file.name;
  fileName.title = file.name;
  viewer.querySelector('.rotate-page-count').textContent = 'Loading pages...';
  viewer.querySelector('.rotate-grid').innerHTML = `
    <div class="rotate-empty-state">Preparing PDF preview...</div>`;
}

function _updatePageCountMeta(viewer) {
  if (!_pdfDoc || !viewer) return;
  const total = _pdfDoc.numPages;
  const deletedCount = _deletedPages.size;
  const meta = viewer.querySelector('.rotate-page-count');
  if (!meta) return;

  if (deletedCount > 0) {
    const remaining = total - deletedCount;
    meta.textContent = `${remaining} of ${total} page${total === 1 ? '' : 's'} (${deletedCount} deleted)`;
  } else {
    meta.textContent = `${total} page${total === 1 ? '' : 's'}`;
  }
}

function _updatePageDeleteState(viewer, index) {
  const card = viewer.querySelector(`.rotate-page-card[data-page-index="${index}"]`);
  if (!card) return;

  const isDeleted = _deletedPages.has(index);
  card.classList.toggle('rotate-card-deleted', isDeleted);

  const deleteBtn = card.querySelector('.rotate-delete-btn');
  if (deleteBtn) {
    deleteBtn.classList.toggle('rotate-delete-btn--active', isDeleted);
    const pageNum = index + 1;
    deleteBtn.title = isDeleted ? `Undo delete for page ${pageNum}` : `Delete page ${pageNum}`;
    deleteBtn.setAttribute('aria-label', deleteBtn.title);
  }

  const rotBtns = card.querySelectorAll('.rotate-rot-btn');
  rotBtns.forEach((btn) => {
    btn.disabled = isDeleted;
  });

  _updatePageCountMeta(viewer);
}

function _toggleDeletePage(index, viewer) {
  if (_deletedPages.has(index)) {
    _deletedPages.delete(index);
  } else {
    _deletedPages.add(index);
  }
  _updatePageDeleteState(viewer, index);
}

function _buildPageCards(viewer, pageCount) {
  const grid = viewer.querySelector('.rotate-grid');
  grid.innerHTML = '';

  for (let i = 0; i < pageCount; i += 1) {
    const pageNumber = i + 1;
    const card = document.createElement('div');
    card.className = 'rotate-page-card pdf-page-card';
    card.style.setProperty('--pdf-preview-color', '#00E5C0');
    card.dataset.pageIndex = String(i);
    card.setAttribute('role', 'listitem');
    card.innerHTML = `
      <div class="rotate-thumb-stage">
        <div class="rotate-thumb-skeleton" aria-hidden="true"></div>
        <button class="pdf-page-expand" type="button" aria-label="Open page ${pageNumber} preview" title="Open clear page preview">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <path d="M7 3H3v4M13 3h4v4M17 13v4h-4M7 17H3v-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <div class="rotate-deleted-overlay">
          <svg width="22" height="22" viewBox="0 0 16 16" fill="none">
            <path d="M2 4h12M5.333 4V2.667a1.333 1.333 0 0 1 1.334-1.334h2.666a1.333 1.333 0 0 1 1.334 1.334V4m2 0v9.333a1.333 1.333 0 0 1-1.334 1.333H4.667a1.333 1.333 0 0 1-1.334-1.333V4h9.334z" stroke="#FF4D4D" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>DELETED</span>
        </div>
      </div>
      <div class="rotate-page-number">Page ${pageNumber}</div>
      <div class="rotate-page-actions">
        <button class="rotate-page-btn rotate-rot-btn" type="button" title="Rotate page ${pageNumber} left" aria-label="Rotate page ${pageNumber} left">&#8634;</button>
        <button class="rotate-page-btn rotate-rot-btn" type="button" title="Rotate page ${pageNumber} right" aria-label="Rotate page ${pageNumber} right">&#8635;</button>
        <button class="rotate-page-btn rotate-delete-btn" type="button" title="Delete page ${pageNumber}" aria-label="Delete page ${pageNumber}">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
            <path d="M2 4h12M5.333 4V2.667a1.333 1.333 0 0 1 1.334-1.334h2.666a1.333 1.333 0 0 1 1.334 1.334V4m2 0v9.333a1.333 1.333 0 0 1-1.334 1.333H4.667a1.333 1.333 0 0 1-1.334-1.333V4h9.334z" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>`;

    const [leftBtn, rightBtn] = card.querySelectorAll('.rotate-rot-btn');
    const deleteBtn = card.querySelector('.rotate-delete-btn');
    const expandBtn = card.querySelector('.pdf-page-expand');

    leftBtn.addEventListener('click', () => _rotatePage(i, -90, viewer));
    rightBtn.addEventListener('click', () => _rotatePage(i, 90, viewer));
    deleteBtn.addEventListener('click', () => _toggleDeletePage(i, viewer));
    expandBtn.addEventListener('click', async (event) => {
      event.stopPropagation();
      // Toggle: if preview is already open for this button, close it
      if (isPreviewOpenFor(expandBtn)) {
        closePdfPagePreview();
        return;
      }
      const source = card.querySelector('.rotate-thumb-stage canvas');
      if (!source) {
        pushNotification({ type: 'info', message: `Page ${pageNumber} preview is still loading.` });
        return;
      }
      const opened = await openPdfPagePreview({
        source,
        pageNumber,
        color: '#00E5C0',
        rotation: _rotations[i] || 0,
        opener: expandBtn,
      });
      if (!opened) pushNotification({ type: 'warning', message: `Could not open page ${pageNumber} preview.` });
    });

    grid.appendChild(card);
  }
}

function _updatePageRotation(viewer, index) {
  const card = viewer.querySelector(`.rotate-page-card[data-page-index="${index}"]`);
  if (!card) return;

  const rotation = _rotations[index] || 0;
  const canvas = card.querySelector('canvas');

  if (canvas) canvas.style.transform = `rotate(${rotation}deg)`;
}

function _rotatePage(index, delta, viewer) {
  if (_deletedPages.has(index)) return;
  _rotations[index] = (_rotations[index] || 0) + delta;
  _updatePageRotation(viewer, index);
}

function _rotateAll(delta, viewer) {
  _rotations = _rotations.map((value, index) => {
    if (_deletedPages.has(index)) return value;
    return value + delta;
  });
  _rotations.forEach((_, index) => {
    if (!_deletedPages.has(index)) {
      _updatePageRotation(viewer, index);
    }
  });
}

async function _renderPage(pdfDoc, pageNumber, viewer, token) {
  if (!pdfDoc || token !== _renderToken) return;
  const page = await pdfDoc.getPage(pageNumber);
  if (token !== _renderToken) return;

  const viewport = page.getViewport({ scale: THUMBNAIL_SCALE });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  await page.render({ canvasContext: context, viewport }).promise;
  if (token !== _renderToken) return;

  const card = viewer.querySelector(`.rotate-page-card[data-page-index="${pageNumber - 1}"]`);
  const stage = card && card.querySelector('.rotate-thumb-stage');
  if (!stage) return;

  const skeleton = stage.querySelector('.rotate-thumb-skeleton');
  if (skeleton) skeleton.remove();

  const existingCanvas = stage.querySelector('canvas');
  if (existingCanvas) existingCanvas.remove();

  const overlay = stage.querySelector('.rotate-deleted-overlay');
  if (overlay) {
    stage.insertBefore(canvas, overlay);
  } else {
    stage.appendChild(canvas);
  }
  _updatePageRotation(viewer, pageNumber - 1);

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
        _renderPage(pdfDoc, p, viewer, token).catch(() => {
          const card = viewer.querySelector(`.rotate-page-card[data-page-index="${p - 1}"]`);
          const stage = card && card.querySelector('.rotate-thumb-stage');
          if (stage && !stage.querySelector('canvas')) {
            stage.innerHTML = '<span class="rotate-empty-state">Preview failed</span>';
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
          _renderPage(pdfDoc, p, viewer, token).catch(() => {
            const card = viewer.querySelector(`.rotate-page-card[data-page-index="${p - 1}"]`);
            const stage = card && card.querySelector('.rotate-thumb-stage');
            if (stage && !stage.querySelector('canvas')) {
              stage.innerHTML = '<span class="rotate-empty-state">Preview failed</span>';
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

function _scrollRotateViewerIntoView(viewer) {
  const mainContent = document.getElementById('main-content');
  if (!mainContent || !viewer) return;

  requestAnimationFrame(() => {
    const viewerTop = viewer.getBoundingClientRect().top + mainContent.scrollTop - 70;
    const targetScrollTop = Math.max(0, viewerTop);
    if (_scrollToStartBtn?.scrollContainer === mainContent) {
      _scrollToStartBtn.setInitialPosition(targetScrollTop);
    }
    mainContent.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
  });
}

async function _loadPdfIntoViewer(container, file) {
  const targetContainer = container || document.getElementById('explore-section') || document.body;
  const { viewer } = _getSwapParts(targetContainer);
  if (!viewer) return;

  _selectedFile = file;
  _pdfDoc = null;
  _rotations = [];
  _deletedPages.clear();
  _activeContainer = targetContainer;
  _renderToken += 1;
  const token = _renderToken;

  const tool = getActiveTool();
  const color = tool?.color || '#00E5C0';
  const zone = document.getElementById('drop-zone');
  _loadingToolId = tool?.id || null;
  showScanProgress(zone, color, 'Preparing PDF pages…', tool?.id);



  _showLoading(viewer, file);

  try {
    const pdfDoc = await loadPdfDocument(file);
    if (token !== _renderToken) return;

    _pdfDoc = pdfDoc;
    _rotations = Array(pdfDoc.numPages).fill(0);
    const fileName = viewer.querySelector('.rotate-file-name');
    fileName.textContent = file.name;
    fileName.title = file.name;
    _updatePageCountMeta(viewer);
    
    // Clear search input on new PDF load
    const searchInput = viewer.querySelector('.rotate-search-input');
    if (searchInput) searchInput.value = '';

    // Build all page cards with skeleton placeholders
    _buildPageCards(viewer, pdfDoc.numPages);
    
    // Show the viewer immediately - don't wait for thumbnails
    const viewerVisible = _showViewer(targetContainer, token);
    await viewerVisible;
    _scrollRotateViewerIntoView(viewer);
    
    // Clear scan progress and show thumbnail
    const firstPageCanvas = viewer.querySelector('.rotate-page-card[data-page-index="0"] .rotate-thumb-stage canvas');
    resetZoneContent(zone);
    _showRotateDropzoneThumbnail(
      file,
      color,
      firstPageCanvas ? firstPageCanvas.toDataURL('image/jpeg', 0.95) : null,
    );
    _loadingToolId = null;
    
    // Now start progressive thumbnail rendering in background
    // For large PDFs (300+), first 100 pages load, then viewer shows, then rest load
    await _renderThumbnailsQueue(viewer, token);
    
    // Update thumbnail after first page renders
    const updatedCanvas = viewer.querySelector('.rotate-page-card[data-page-index="0"] .rotate-thumb-stage canvas');
    if (updatedCanvas && updatedCanvas !== firstPageCanvas) {
      _showRotateDropzoneThumbnail(
        file,
        color,
        updatedCanvas.toDataURL('image/jpeg', 0.95),
      );
    }
  } catch (err) {
    if (token !== _renderToken) return;
    viewer.querySelector('.rotate-grid').innerHTML = `
      <div class="rotate-empty-state">Could not preview this PDF.</div>`;
    const viewerVisible = _showViewer(targetContainer, token);
    await viewerVisible;
    _loadingToolId = null;
    showError(zone, err.message || 'Could not preview this PDF.', tool?.id);
    await viewerVisible;
    _scrollRotateViewerIntoView(viewer);
    pushNotification({
      type: 'error',
      message: 'Could not read PDF',
      detail: err.message || 'Preview failed.',
    });
  }
}

async function _applyAndSave(viewer) {
  if (!_selectedFile || !_rotations.length) return;

  const remainingPages = _pdfDoc ? (_pdfDoc.numPages - _deletedPages.size) : 1;
  if (remainingPages <= 0) {
    pushNotification({
      type: 'warning',
      message: 'Cannot Save PDF',
      detail: 'All pages are marked as deleted. At least one page must remain.',
    });
    return;
  }

  const fileData = _selectedFile;
  const rotationsData = [..._rotations];
  const deletedList = Array.from(_deletedPages);

  // 1. Disappear pages window (viewer) immediately
  if (_activeContainer) {
    _closeViewer(_activeContainer);
  }

  // 2. Scroll main content area to top smoothly
  const mainContent = document.getElementById('main-content');
  if (mainContent) {
    mainContent.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // 3. Setup tool & dropzone progress UI
  const tool = getActiveTool();
  const color = (tool && tool.color) || '#00E5C0';
  const zone = document.getElementById('drop-zone');

  const hasDeleted = deletedList.length > 0;
  const outName = `${hasDeleted ? 'modified' : 'rotated'}_${_baseName(fileData.name)}.pdf`;

  if (zone) {
    resetZoneContent(zone);
    showProgress(zone, 15, color, 'Processing PDF…', tool?.id);
  }

  // 4. Register background progress job (triggers bg progress bar)
  setBgJob({ jobId: null, tool, filename: outName, progress: 15, state: 'running', sse: null });
  syncBgJobBar();

  try {
    const file = await _fileToBase64(fileData);

    if (zone) updateProgress(zone, 50, color, tool.id);
    const bgMid = getBgJob();
    if (bgMid) {
      bgMid.progress = 50;
      syncBgJobBar();
    }

    const res = await fetch(`${BACKEND}/api/rotate-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file,
        rotations: rotationsData,
        deleted_pages: deletedList,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      const detail = json.detail;
      throw new Error(typeof detail === 'string' ? detail : `Server error ${res.status}`);
    }

    const output = json.file || json.output || json.pdf || json.data;
    if (!output) throw new Error('Backend did not return a PDF.');

    // Convert base64 payload into Blob for dropzone download card
    const bytes = atob(output);
    const uint8 = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i += 1) {
      uint8[i] = bytes.charCodeAt(i);
    }
    const blob = new Blob([uint8], { type: 'application/pdf' });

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

    const onReset = () => {
      removeRotatePanel();
      clearBgJob();
      const activeTool = getActiveTool();
      if (activeTool) {
        import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
          if (_updateDropZoneForTool) _updateDropZoneForTool(activeTool);
        }).catch(() => {});
      }
    };

    if (zone) {
      setTimeout(() => showDownloadBlobCard(zone, blob, outName, color, onReset, tool.id), 200);
    }

    if (getActiveTool()?.id !== tool?.id) {
      pushNotification({
        type: 'success',
        message: hasDeleted ? 'PDF Pages Updated' : 'PDF Rotated',
        detail: hasDeleted
          ? `${outName} (${deletedList.length} page${deletedList.length === 1 ? '' : 's'} deleted)`
          : outName,
      });
    }
  } catch (err) {
    if (zone) showError(zone, err.message || 'Unable to save modified PDF.', tool?.id);
    clearBgJob();
    pushNotification({
      type: 'error',
      message: 'Save failed',
      detail: err.message || 'Unable to save modified PDF.',
    });
  }
}

/**
 * Called when a PDF file is dropped or picked via the main drop zone
 * while the Rotate Pages tool is active.
 * @param {File} file
 */
export function handleRotateFilePicked(file) {
  if (!file || !_isPdfFile(file)) {
    pushNotification({
      type: 'warning',
      message: 'Invalid File Format. Please select a valid PDF file.',
    });
    return;
  }

  const container = document.getElementById('explore-section') || document.body;
  _loadPdfIntoViewer(container, file);
}

export function openRotateFilePicker(container, tool) {
  const input = _ensureFileInput();
  input.value = '';
  input.onchange = () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;

    if (!_isPdfFile(file)) {
      pushNotification({
        type: 'warning',
        message: 'Invalid File Format. Please select a valid PDF file.',
      });
      return;
    }

    _loadPdfIntoViewer(container, file);
  };

  input.click();
}

