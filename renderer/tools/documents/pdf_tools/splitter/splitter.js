/**
 * tools/documents/pdf_tools/splitter/splitter.js
 *
 * Self-contained Splitter tool module.
 * Owns all split-specific state, scan flow, panel UI, and submission logic.
 *
 * Exports:
 *   handleSplitFilePicked(file)  – call when a file is chosen while Split is active
 *   removeSplitPanel()           – call to tear down the panel (tool change / reset)
 *   autoChunkSize(n)             – mirrors backend _auto_chunk_size logic
 */

import { getActiveTool, setBgJob, getBgJob, syncBgJobBar, clearBgJob } from '../../../../scripts/toolstate.js';
import { pushNotification } from '../../../../scripts/notificationStore.js';
import {
  showScanProgress,
  showProgress,
  updateProgress,
  resetZoneContent,
  showDownload,
  showError,
} from '../../../shared/progress.js';
import { getOfflinePdfInfo, loadPdfDocument, yieldToMain } from '../../../shared/pdfRenderer.js';
import { ScrollToStartButton } from '../../../shared/ScrollToStartButton.js';

const BACKEND = 'http://127.0.0.1:8765';
const THUMBNAIL_SCALE = 1.5;
const _PART_COLORS = ['#E8924A', '#00E5C0', '#60A5FA', '#A78BFA', '#F472B6', '#34D399', '#FBBF24', '#FB7185'];

// ─── MODULE STATE ─────────────────────────────────────────────────────────────

let _splitFile       = null;
let _splitPageCount  = 0;
let _splitBaseName   = '';   // original filename (no extension) for download naming
let _pdfDoc          = null;
let _renderToken     = 0;
let _scanToken       = 0;
let _activeContainer = null;
let _parts           = [{ start: null, end: null }];
let _activePartIndex = 0;
let _activeSplitPreviewOpener = null; // tracks which expand btn has the preview open
let _loadingToolId = null;
let _scrollToStartBtn = null; // ScrollToStartButton instance

document.addEventListener('progress-cancelled', (event) => {
  if (!_loadingToolId || event.detail?.toolId !== _loadingToolId) return;
  _loadingToolId = null;
  removeSplitPanel();
});

// ─── HELPERS ──────────────────────────────────────────────────────────────────

/**
 * Return the default auto-split chunk size based on total page count.
 * Mirrors the same logic in backend/tools/documents/pdf_tools/splitter/engine.py
 * @param {number} totalPages
 * @returns {number}
 */
export function autoChunkSize(totalPages) {
  if (totalPages <= 100) return 10;
  if (totalPages <= 400) return 25;
  return 50;
}

function _escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── SPLIT PANEL ──────────────────────────────────────────────────────────────

/** Remove the split info panel, page grid viewer, and thumbnail if they exist. */
export function removeSplitPanel() {
  _scanToken += 1;
  _loadingToolId = null;
  const existing = document.getElementById('split-info-panel');
  if (existing) existing.remove();
  // Remove thumbnail from drop zone too
  const zone = document.getElementById('drop-zone');
  if (zone) {
    const thumb = zone.querySelector('.dz-pdf-thumb-wrap');
    if (thumb) thumb.remove();
    zone.classList.remove('dz-has-thumb');
  }
  _closeSplitViewer();
  _splitFile       = null;
  _splitPageCount  = 0;
  _splitBaseName   = '';
  _pdfDoc          = null;
  _parts           = [{ start: null, end: null }];
  _activePartIndex = 0;
}

/**
 * Build and insert the split info panel below the drop zone inside the hero card.
 * @param {number} totalPages
 * @param {string} color
 */
function _showSplitPanel(totalPages, color) {
  // Only remove the DOM element — state variables were just set by caller
  const existing = document.getElementById('split-info-panel');
  if (existing) existing.remove();

  const heroCard = document.querySelector('.hero-card');
  if (!heroCard) return;

  const panel = document.createElement('div');
  panel.id = 'split-info-panel';
  panel.className = 'split-info-panel';
  panel.style.setProperty('--split-color', color);

  panel.innerHTML = `
    <div class="sip-header">
      <span class="sip-pages-badge">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="3" y="1" width="10" height="14" rx="2" stroke="${color}" stroke-width="1.3"/>
          <line x1="5" y1="5"  x2="11" y2="5"  stroke="${color}" stroke-width="1.1" stroke-linecap="round"/>
          <line x1="5" y1="8"  x2="11" y2="8"  stroke="${color}" stroke-width="1.1" stroke-linecap="round"/>
          <line x1="5" y1="11" x2="9"  y2="11" stroke="${color}" stroke-width="1.1" stroke-linecap="round"/>
        </svg>
        <span class="sip-total-label">Total pages: <strong>${totalPages}</strong></span>
      </span>
      <div style="display:flex;align-items:center;gap:8px;">
        <button class="sip-change-btn" id="sip-open-grid-btn" type="button" title="Open visual page grid">Page Grid</button>
        <button class="sip-change-btn" id="sip-change-btn" type="button" title="Pick a different file">Change file</button>
      </div>
    </div>
    <div class="sip-range-row">
      <span class="sip-range-label">Page range <span class="sip-required">(required)</span></span>
      <div class="sip-inputs">
        <input class="sip-input" id="sip-from" type="number" min="1" max="${totalPages}" placeholder="From" required aria-label="First page" />
        <span class="sip-sep">–</span>
        <input class="sip-input" id="sip-to"   type="number" min="1" max="${totalPages}" placeholder="To" required aria-label="Last page" />
      </div>
      <button class="sip-split-btn" id="sip-split-btn">Split PDF</button>
    </div>`;

  heroCard.appendChild(panel);

  // Animate in
  requestAnimationFrame(() => panel.classList.add('split-info-panel--visible'));

  // "Page Grid" reopens the visual page grid viewer
  panel.querySelector('#sip-open-grid-btn')?.addEventListener('click', () => {
    if (_splitFile) _openSplitViewer(_splitFile, color);
  });

  // "Change file" resets to drop zone state
  panel.querySelector('#sip-change-btn').addEventListener('click', () => {
    const tool = getActiveTool();
    removeSplitPanel();
    resetZoneContent(document.getElementById('drop-zone'));
    // Re-apply the tool-selected state to the drop zone
    if (tool) {
      // Import dynamically to avoid circular dep — updateDropZone lives in dropzone.js
      import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
        if (_updateDropZoneForTool) _updateDropZoneForTool(tool);
      }).catch(() => {});
    }
  });

  const fromEl = panel.querySelector('#sip-from');
  const toEl   = panel.querySelector('#sip-to');

  // "Split PDF" button submits
  panel.querySelector('#sip-split-btn').addEventListener('click', () => {
    if (!_splitFile) return;
    const fromVal = fromEl.value.trim();
    const toVal   = toEl.value.trim();

    const s = Number(fromVal);
    const e = Number(toVal);
    if (!fromVal || !toVal || !Number.isInteger(s) || !Number.isInteger(e) || s < 1 || e > _splitPageCount || s > e) {
      pushNotification({
        type: 'warning',
        message: 'Please select a page range to split.',
      });
      return;
    }

    _submitSplitFile(_splitFile, fromVal, toVal);
  });
}

// ─── SPLIT PAGE GRID VIEWER (matches rotate.js UX/UI) ─────────────────────────

function _partColor(idx) {
  return _PART_COLORS[idx % _PART_COLORS.length];
}

function _getValidParts() {
  return _parts
    .filter((p) => Number.isInteger(p.start) && Number.isInteger(p.end) && p.start >= 1 && p.end >= p.start)
    .map((p) => ({ start: p.start, end: p.end }));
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

  let viewer = target.querySelector('#split-viewer') || swap.querySelector('#split-viewer');

  if (!viewer) {
    viewer = document.createElement('div');
    viewer.id = 'split-viewer';
    viewer.className = 'split-viewer';
    viewer.innerHTML = `
      <div class="split-topbar">
        <div class="split-topbar-row">
          <div class="split-topbar-left">
            <button class="split-back-btn" type="button" title="Back to PDF tools" data-clear-tool-files>
              <span aria-hidden="true">&larr;</span>
              <span>Back</span>
            </button>
            <div class="split-file-meta">
              <div class="split-file-pill">
                <svg class="split-file-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4 1.5h5.5L13 5v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
                  <path d="M9.5 1.5V5H13" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
                </svg>
                <span class="split-file-name" title="No PDF selected">No PDF selected</span>
              </div>
              <span class="split-page-count" title="PDF page count and split selection">
                <svg class="split-page-count-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4 1.5h5.5L13 5v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
                  <path d="M9.5 1.5V5H13M5.5 8h5M5.5 10.5h5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                <span class="split-page-count-text">0 pages</span>
              </span>
            </div>
          </div>
          <div class="split-actions">
            <button class="split-action-btn" id="split-add-part-btn" type="button">+ Add Part</button>
            <button class="split-action-btn" id="split-clear-parts-btn" type="button">Clear Parts</button>
            <button class="split-action-btn split-save-btn" id="split-viewer-save-btn" type="button">Split PDF</button>
          </div>
        </div>
        <div class="split-topbar-subrow">
          <div class="split-parts-bar" id="split-parts-bar"></div>
          <div class="split-search-wrap">
            <svg class="split-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none">
              <circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.3"/>
              <path d="M11 11L14 14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
            <input class="split-search-input" type="text" placeholder="Go to page (e.g. 5)..." aria-label="Go to page" />
            <button class="split-search-btn" type="button" title="Find page">Find</button>
          </div>
        </div>
      </div>
      <div class="split-grid" role="list"></div>`;
    swap.appendChild(viewer);

    viewer.querySelector('.split-back-btn').addEventListener('click', () => {
      const tool = getActiveTool();
      removeSplitPanel();
      resetZoneContent(document.getElementById('drop-zone'));
      if (tool) {
        import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
          if (_updateDropZoneForTool) _updateDropZoneForTool(tool);
        }).catch(() => {});
      }
      document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    });

    viewer.querySelector('#split-add-part-btn').addEventListener('click', () => {
      _parts.push({ start: null, end: null });
      _activePartIndex = _parts.length - 1;
      _refreshPartsUI(viewer);
    });

    viewer.querySelector('#split-clear-parts-btn').addEventListener('click', () => {
      _parts = [{ start: null, end: null }];
      _activePartIndex = 0;
      _refreshPartsUI(viewer);
    });

    viewer.querySelector('#split-viewer-save-btn').addEventListener('click', () => {
      if (!_splitFile) return;
      const incompleteIdx = _parts.findIndex((p) => p.start !== null && p.end === null);
      if (incompleteIdx !== -1) {
        pushNotification({
          type: 'warning',
          message: `Part ${incompleteIdx + 1} incomplete`,
          detail: `Click an end page for Part ${incompleteIdx + 1} (currently starts at page ${_parts[incompleteIdx].start}).`,
        });
        return;
      }
      const validParts = _getValidParts();
      if (validParts.length > 0) {
        _submitSplitFile(_splitFile, '', '', validParts);
        return;
      }
      const fromEl = document.getElementById('sip-from');
      const toEl = document.getElementById('sip-to');
      const fromVal = fromEl?.value.trim() || '';
      const toVal = toEl?.value.trim() || '';
      const start = Number(fromVal);
      const end = Number(toVal);
      if (!fromVal || !toVal || !Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > _splitPageCount || start > end) {
        pushNotification({
          type: 'warning',
          message: 'Page range required',
          detail: `Enter a valid start and end page between 1 and ${_splitPageCount}, or select a complete range in the grid.`,
        });
        return;
      }
      _submitSplitFile(_splitFile, fromVal, toVal);
    });

    // Find Page logic (exact match with rotate.js)
    const searchInput = viewer.querySelector('.split-search-input');
    const searchBtn = viewer.querySelector('.split-search-btn');

    const performSearch = (doScroll = true) => {
      const grid = viewer.querySelector('.split-grid');
      if (!searchInput || !grid) return;

      const val = searchInput.value.trim();
      const cards = viewer.querySelectorAll('.split-page-card');

      if (!val) {
        cards.forEach((c) => c.classList.remove('split-card-highlight'));
        return;
      }

      const matchNum = val.match(/\d+/);
      if (!matchNum) {
        cards.forEach((c) => c.classList.remove('split-card-highlight'));
        return;
      }

      const targetPageNum = parseInt(matchNum[0], 10);
      const targetIndex = targetPageNum - 1;

      let targetCard = null;
      cards.forEach((card) => {
        const pIdx = parseInt(card.dataset.pageIndex, 10);
        if (pIdx === targetIndex) {
          card.classList.add('split-card-highlight');
          targetCard = card;
        } else {
          card.classList.remove('split-card-highlight');
        }
      });

      if (targetCard) {
        if (doScroll) {
          const cardRect = targetCard.getBoundingClientRect();
          const topbar = viewer.querySelector('.split-topbar');
          const topbarHeight = topbar ? topbar.offsetHeight : 80;

          if (grid.scrollHeight > grid.clientHeight + 10) {
            const gridRect = grid.getBoundingClientRect();
            const gridTargetScroll = grid.scrollTop + (cardRect.top - gridRect.top) - 16;
            grid.scrollTo({ top: Math.max(0, gridTargetScroll), behavior: 'smooth' });
          }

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

function _showSplitViewer(container, color, token) {
  const { cardView, viewer } = _getSwapParts(container);
  if (!cardView || !viewer) return Promise.resolve();

  viewer.style.setProperty('--split-color', color);
  document.body.classList.add('has-split-viewer');
  cardView.style.opacity = '0';
  cardView.style.transform = 'translateY(8px)';
  return new Promise((resolve) => setTimeout(() => {
    if (token !== _renderToken) {
      resolve();
      return;
    }
    cardView.classList.add('split-hidden');
    viewer.classList.add('split-viewer--visible');
    
    // Initialize scroll-to-start button for the grid
    const grid = viewer.querySelector('.split-grid');
    if (grid && (!_scrollToStartBtn || _scrollToStartBtn.isDestroyed)) {
      _scrollToStartBtn = new ScrollToStartButton(grid, {
        accentColor: color,
        scrollContainer: document.getElementById('main-content') || document.documentElement,
        rowsBeforeShowing: 3,
        debounceMs: 180
      });
    } else if (_scrollToStartBtn) {
      // Update color if button already exists
      _scrollToStartBtn.setAccentColor(color);
      _scrollToStartBtn.resetInitialPosition();
    }
    
    resolve();
  }, 300));
}

function _closeSplitViewer() {
  const explore = document.getElementById('explore-section');
  const target = _activeContainer || explore || document.body;
  const swap = target.querySelector('#pdf-tools-swap') || explore?.querySelector('#pdf-tools-swap');
  const cardView = swap?.querySelector('#pdf-tools-card-view');
  const viewer = swap?.querySelector('#split-viewer') || document.getElementById('split-viewer');

  document.body.classList.remove('has-split-viewer');
  _closeSplitPagePreview();
  _renderToken += 1;
  
  // Destroy scroll-to-start button
  if (_scrollToStartBtn) {
    _scrollToStartBtn.destroy();
    _scrollToStartBtn = null;
  }

  if (viewer) viewer.classList.remove('split-viewer--visible');
  if (cardView) {
    cardView.classList.remove('split-hidden');
    requestAnimationFrame(() => {
      cardView.style.opacity = '1';
      cardView.style.transform = 'translateY(0)';
    });
  }
}

function _refreshPartsUI(viewer) {
  if (!viewer) return;
  const partsBar = viewer.querySelector('#split-parts-bar');
  const total = _pdfDoc ? _pdfDoc.numPages : _splitPageCount;
  const validParts = _getValidParts();

  const meta = viewer.querySelector('.split-page-count-text');
  if (meta) {
    meta.textContent = validParts.length > 0
      ? `${total} page${total === 1 ? '' : 's'} · ${validParts.length} part${validParts.length === 1 ? '' : 's'} selected`
      : `${total} page${total === 1 ? '' : 's'} · Click start & end page for Part ${_activePartIndex + 1}`;
  }

  if (partsBar) {
    partsBar.innerHTML = '';
    _parts.forEach((part, idx) => {
      const pColor = _partColor(idx);
      const isActive = idx === _activePartIndex;
      const pill = document.createElement('div');
      pill.className = `split-part-pill${isActive ? ' split-part-pill--active' : ''}`;
      pill.style.setProperty('--part-color', pColor);

      const statusText = part.start === null
        ? 'Click start'
        : (part.end === null ? `p.${part.start} → end` : `${part.end - part.start + 1}p`);

      pill.innerHTML = `
        <span class="split-part-dot"></span>
        <span class="split-part-title">Part ${idx + 1}</span>
        <span class="split-part-range-inputs">
          <input type="number" class="split-part-num" data-role="start" min="1" max="${total}" placeholder="Start" value="${part.start ?? ''}" aria-label="Part ${idx + 1} start page" />
          <span>–</span>
          <input type="number" class="split-part-num" data-role="end" min="1" max="${total}" placeholder="End" value="${part.end ?? ''}" aria-label="Part ${idx + 1} end page" />
        </span>
        <span class="split-part-status">${statusText}</span>
        ${_parts.length > 1 ? `<button type="button" class="split-part-remove" title="Remove Part ${idx + 1}" aria-label="Remove Part ${idx + 1}">&#x2715;</button>` : ''}`;

      pill.addEventListener('click', (e) => {
        if (e.target.closest('.split-part-remove') || e.target.closest('.split-part-num')) return;
        _activePartIndex = idx;
        _refreshPartsUI(viewer);
      });

      const startInput = pill.querySelector('[data-role="start"]');
      const endInput = pill.querySelector('[data-role="end"]');
      const applyInputs = () => {
        const sVal = parseInt(startInput.value, 10);
        const eVal = parseInt(endInput.value, 10);
        const sOk = !Number.isNaN(sVal) && sVal >= 1 && sVal <= total;
        const eOk = !Number.isNaN(eVal) && eVal >= 1 && eVal <= total;
        part.start = sOk ? sVal : null;
        part.end = eOk ? eVal : null;
        if (part.start !== null && part.end !== null && part.end < part.start) {
          [part.start, part.end] = [part.end, part.start];
        }
        _refreshGridSelection(viewer);
        const statusEl = pill.querySelector('.split-part-status');
        if (statusEl) {
          statusEl.textContent = part.start === null
            ? 'Click start'
            : (part.end === null ? `p.${part.start} → end` : `${part.end - part.start + 1}p`);
        }
      };

      startInput.addEventListener('focus', () => { _activePartIndex = idx; });
      endInput.addEventListener('focus', () => { _activePartIndex = idx; });
      startInput.addEventListener('change', () => { applyInputs(); _refreshPartsUI(viewer); });
      endInput.addEventListener('change', () => { applyInputs(); _refreshPartsUI(viewer); });

      pill.querySelector('.split-part-remove')?.addEventListener('click', (e) => {
        e.stopPropagation();
        _parts.splice(idx, 1);
        if (_activePartIndex >= _parts.length) _activePartIndex = Math.max(0, _parts.length - 1);
        _refreshPartsUI(viewer);
      });

      partsBar.appendChild(pill);
    });
  }

  _refreshGridSelection(viewer);
}

function _refreshGridSelection(viewer) {
  if (!viewer) return;
  const cards = viewer.querySelectorAll('.split-page-card');
  cards.forEach((card) => {
    const pageNum = parseInt(card.dataset.pageIndex, 10) + 1;
    const badgesEl = card.querySelector('.split-card-badges');
    const hintEl = card.querySelector('.split-page-hint');
    if (badgesEl) badgesEl.innerHTML = '';
    if (hintEl) hintEl.textContent = '';

    card.classList.remove('split-card--in-part', 'split-card--endpoint');
    card.style.removeProperty('--card-part-color');

    let matchedColor = null;
    let isEndpoint = false;
    let hintText = '';

    _parts.forEach((part, idx) => {
      const pColor = _partColor(idx);
      const isStart = part.start === pageNum;
      const isEnd = part.end === pageNum;
      const inRange = part.start !== null && part.end !== null && pageNum >= part.start && pageNum <= part.end;

      if (isStart || isEnd || inRange) {
        matchedColor = pColor;
        if (isStart || isEnd) isEndpoint = true;

        if (badgesEl) {
          const badge = document.createElement('span');
          badge.className = 'split-card-badge';
          badge.style.setProperty('--badge-color', pColor);
          if (isStart && isEnd) {
            badge.textContent = `P${idx + 1} · ONLY`;
            hintText = `Part ${idx + 1}`;
          } else if (isStart) {
            badge.textContent = `P${idx + 1} · START`;
            hintText = `Start P${idx + 1}`;
          } else if (isEnd) {
            badge.textContent = `P${idx + 1} · END`;
            hintText = `End P${idx + 1}`;
          } else {
            badge.textContent = `P${idx + 1}`;
            hintText = `Part ${idx + 1}`;
          }
          badgesEl.appendChild(badge);
        }
      }
    });

    if (matchedColor) {
      card.classList.add('split-card--in-part');
      if (isEndpoint) card.classList.add('split-card--endpoint');
      card.style.setProperty('--card-part-color', matchedColor);
      if (hintEl) hintEl.textContent = hintText;
    }
  });

}

function _handleSplitCardClick(pageNum, viewer) {
  let part = _parts[_activePartIndex];
  if (!part) {
    part = { start: null, end: null };
    _parts.push(part);
    _activePartIndex = _parts.length - 1;
  }

  if (part.start === pageNum && part.end === null) {
    // Clicking the pending start again cancels that selection.
    part.start = null;
  } else if (part.start !== null && part.end === pageNum) {
    // Clicking the selected end again leaves the start ready for a new end.
    part.end = null;
  } else if (part.start !== null && part.end !== null && part.start === pageNum) {
    // Clearing a completed range's start clears the whole range.
    part.start = null;
    part.end = null;
  } else if (part.start === null || part.end !== null) {
    part.start = pageNum;
    part.end = null;
  } else {
    part.end = pageNum;
    if (part.end < part.start) {
      [part.start, part.end] = [part.end, part.start];
    }
  }

  _refreshPartsUI(viewer);
}

function _buildSplitPageCards(viewer, pageCount) {
  // If a preview was open from a previous render, close it cleanly
  _closeSplitPagePreview();
  const grid = viewer.querySelector('.split-grid');
  grid.innerHTML = '';

  for (let i = 0; i < pageCount; i += 1) {
    const pageNumber = i + 1;
    const card = document.createElement('div');
    card.className = 'split-page-card';
    card.dataset.pageIndex = String(i);
    card.setAttribute('role', 'listitem');
    card.innerHTML = `
      <div class="split-thumb-stage">
        <div class="split-card-badges"></div>
        <div class="split-thumb-skeleton" aria-hidden="true"></div>
        <button class="split-page-expand" type="button" aria-label="Open page ${pageNumber} preview" title="Open clear page preview">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <path d="M7 3H3v4M13 3h4v4M17 13v4h-4M7 17H3v-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>
      <div class="split-page-footer">
        <span class="split-page-number">Page ${pageNumber}</span>
        <span class="split-page-hint"></span>
      </div>`;

    card.addEventListener('click', () => _handleSplitCardClick(pageNumber, viewer));
    card.querySelector('.split-page-expand').addEventListener('click', (event) => {
      event.stopPropagation();
      const expandBtn = card.querySelector('.split-page-expand');
      // Toggle: if preview is already open for this button, close it
      if (_activeSplitPreviewOpener === expandBtn) {
        _closeSplitPagePreview();
        return;
      }
      _openSplitPagePreview(card, pageNumber, viewer, expandBtn);
    });
    grid.appendChild(card);
  }
}

function _setSplitExpandBtnState(btn, isClose) {
  btn.setAttribute('aria-label', isClose ? 'Close page preview' : (btn.dataset.expandLabel || 'Open page preview'));
  btn.setAttribute('title', isClose ? 'Close preview' : 'Open clear page preview');
  btn.classList.toggle('pdf-page-expand--active', isClose);
  btn.innerHTML = isClose
    ? `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
        <path d="m5.5 5.5 9 9m0-9-9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
       </svg>`
    : `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
        <path d="M7 3H3v4M13 3h4v4M17 13v4h-4M7 17H3v-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
       </svg>`;
}

const SPLIT_PREVIEW_CLOSE_MS = 280;
let _splitPreviewClosing = false;
let _splitPreviewTimer = 0;

function _splitCloseImmediately(arg) {
  return arg === true || (arg != null && typeof arg === 'object' && arg.immediate === true);
}

function _finishSplitPagePreview() {
  clearTimeout(_splitPreviewTimer);
  const preview = document.getElementById('split-page-preview');
  preview?.removeEventListener('animationend', _onSplitPreviewAnimationEnd);
  preview?.remove();
  document.removeEventListener('keydown', _onSplitPreviewKeydown);
  if (_activeSplitPreviewOpener?.isConnected) {
    _setSplitExpandBtnState(_activeSplitPreviewOpener, false);
    _activeSplitPreviewOpener.focus({ preventScroll: true });
  }
  _activeSplitPreviewOpener = null;
  _splitPreviewClosing = false;
}

function _onSplitPreviewAnimationEnd(event) {
  if (event.target !== document.getElementById('split-page-preview') || event.animationName !== 'splitPreviewOut') return;
  _finishSplitPagePreview();
}

function _closeSplitPagePreview(arg) {
  const preview = document.getElementById('split-page-preview');
  if (!preview) {
    _activeSplitPreviewOpener = null;
    _splitPreviewClosing = false;
    return;
  }
  if (_splitCloseImmediately(arg) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    _finishSplitPagePreview();
    return;
  }
  if (_splitPreviewClosing) return;
  _splitPreviewClosing = true;
  preview.classList.add('is-closing');
  preview.addEventListener('animationend', _onSplitPreviewAnimationEnd);
  _splitPreviewTimer = setTimeout(_finishSplitPagePreview, SPLIT_PREVIEW_CLOSE_MS + 80);
}

function _splitPointInElement(event, element) {
  const rect = element.getBoundingClientRect();
  return event.clientX >= rect.left && event.clientX <= rect.right
    && event.clientY >= rect.top && event.clientY <= rect.bottom;
}

function _splitEventHitsClose(event, preview) {
  const button = preview.querySelector('.split-page-preview-close');
  if (!button) return false;
  return event.target === button || button.contains(event.target) || _splitPointInElement(event, button);
}

function _onSplitPreviewKeydown(event) {
  if (event.key === 'Escape') _closeSplitPagePreview();
}

function _openSplitPagePreview(card, pageNumber, viewer, opener) {
  const sourceCanvas = card.querySelector('.split-thumb-stage canvas');
  if (!sourceCanvas) {
    pushNotification({ type: 'info', message: `Page ${pageNumber} preview is still loading.` });
    return;
  }

  _closeSplitPagePreview(true);
  const preview = document.createElement('div');
  preview.id = 'split-page-preview';
  preview.className = 'split-page-preview';
  preview.setAttribute('role', 'dialog');
  preview.setAttribute('aria-modal', 'true');
  preview.setAttribute('aria-label', `Page ${pageNumber} preview`);
  preview.style.setProperty('--split-color', viewer.style.getPropertyValue('--split-color') || '#E8924A');
  preview.innerHTML = `
    <div class="split-page-preview-frame">
      <button class="split-page-preview-close" type="button" aria-label="Close page preview" title="Close preview">
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <path d="m5.5 5.5 9 9m0-9-9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
      </button>
      <div class="split-page-preview-sheet"><canvas></canvas></div>
    </div>
    <div class="split-page-preview-caption">Page ${pageNumber}</div>`;
  const canvas = preview.querySelector('canvas');
  canvas.width = sourceCanvas.width;
  canvas.height = sourceCanvas.height;
  canvas.getContext('2d', { alpha: false }).drawImage(sourceCanvas, 0, 0);
  preview.addEventListener('click', (event) => {
    if (event.target === preview) _closeSplitPagePreview();
  });
  // Capture the close control before the page canvas or other app layers can swallow it.
  preview.addEventListener('pointerdown', (event) => {
    if (!_splitEventHitsClose(event, preview)) return;
    event.preventDefault();
    event.stopPropagation();
    _closeSplitPagePreview();
  }, true);
  preview.querySelector('.split-page-preview-close').addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    _closeSplitPagePreview();
  });
  document.body.appendChild(preview);
  document.addEventListener('keydown', _onSplitPreviewKeydown);
  // Track opener and switch it to X (close) state
  _activeSplitPreviewOpener = opener || null;
  if (opener) _setSplitExpandBtnState(opener, true);
  preview.querySelector('.split-page-preview-close').focus();
}

async function _renderSplitPage(pdfDoc, pageNumber, viewer, token) {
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

  const card = viewer.querySelector(`.split-page-card[data-page-index="${pageNumber - 1}"]`);
  const stage = card && card.querySelector('.split-thumb-stage');
  if (!stage) return;

  stage.querySelector('.split-thumb-skeleton')?.remove();
  stage.querySelector('canvas')?.remove();
  stage.appendChild(canvas);
}

async function _renderSplitThumbnailsQueue(viewer, token) {
  const pdfDoc = _pdfDoc;
  if (!pdfDoc) return false;
  const numPages = pdfDoc.numPages;

  // Progressive loading: for large PDFs (300+ pages), load first 100 immediately,
  // then continue loading the rest with skeleton placeholders
  const LARGE_PDF_THRESHOLD = 300;
  const INITIAL_LOAD_COUNT = 100;
  // Keep thumbnail work out of the active scroll path. Rendering one page at
  // a time and waiting for an idle slot lets input/scroll frames win priority.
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
        _renderSplitPage(pdfDoc, p, viewer, token).catch(() => {
          const card = viewer.querySelector(`.split-page-card[data-page-index="${p - 1}"]`);
          const stage = card && card.querySelector('.split-thumb-stage');
          if (stage && !stage.querySelector('canvas')) {
            stage.querySelector('.split-thumb-skeleton')?.remove();
            const err = document.createElement('span');
            err.className = 'split-empty-state';
            err.textContent = 'Preview failed';
            stage.appendChild(err);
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
          _renderSplitPage(pdfDoc, p, viewer, token).catch(() => {
            const card = viewer.querySelector(`.split-page-card[data-page-index="${p - 1}"]`);
            const stage = card && card.querySelector('.split-thumb-stage');
            if (stage && !stage.querySelector('canvas')) {
              stage.querySelector('.split-thumb-skeleton')?.remove();
              const err = document.createElement('span');
              err.className = 'split-empty-state';
              err.textContent = 'Preview failed';
              stage.appendChild(err);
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

function _scrollSplitViewerIntoView(viewer) {
  const mainContent = document.getElementById('main-content');
  if (!mainContent || !viewer) return;

  requestAnimationFrame(() => {
    const viewerTop = viewer.getBoundingClientRect().top + mainContent.scrollTop - 70;
    const targetScrollTop = Math.max(0, viewerTop);
    _scrollToStartBtn?.setInitialPosition(targetScrollTop);
    mainContent.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
  });
}

async function _openSplitViewer(file, color, onVisible) {
  const targetContainer = document.getElementById('explore-section') || document.body;
  const { viewer } = _getSwapParts(targetContainer);
  if (!viewer) return;

  _activeContainer = targetContainer;
  _renderToken += 1;
  const token = _renderToken;

  const fileNameEl = viewer.querySelector('.split-file-name');
  if (fileNameEl) {
    fileNameEl.textContent = file.name;
    fileNameEl.title = file.name;
  }

  const searchInput = viewer.querySelector('.split-search-input');
  if (searchInput) searchInput.value = '';

  if (_pdfDoc && _splitFile === file) {
    _buildSplitPageCards(viewer, _pdfDoc.numPages);
    _refreshPartsUI(viewer);
    
    // Show viewer immediately with skeleton placeholders
    await _showSplitViewer(targetContainer, color, token);
    onVisible?.();
    _scrollSplitViewerIntoView(viewer);
    
    // Then render thumbnails progressively
    await _renderSplitThumbnailsQueue(viewer, token);
    return;
  }

  viewer.querySelector('.split-page-count-text').textContent = 'Loading pages...';
  viewer.querySelector('.split-grid').innerHTML = '<div class="split-empty-state">Preparing PDF preview...</div>';

  try {
    const pdfDoc = await loadPdfDocument(file);
    if (token !== _renderToken) return;

    _pdfDoc = pdfDoc;
    const numPages = pdfDoc.numPages;
    
    // Build all page cards with skeleton placeholders
    _buildSplitPageCards(viewer, numPages);
    _refreshPartsUI(viewer);
    
    // Show the viewer immediately - don't wait for thumbnails
    await _showSplitViewer(targetContainer, color, token);
    onVisible?.();
    _scrollSplitViewerIntoView(viewer);
    
    // Now start progressive thumbnail rendering in background
    // For large PDFs (300+), first 100 pages load, then viewer shows, then rest load
    await _renderSplitThumbnailsQueue(viewer, token);
  } catch (err) {
    viewer.querySelector('.split-grid').innerHTML = '<div class="split-empty-state">Could not preview this PDF.</div>';
    if (token === _renderToken) {
      const viewerVisible = _showSplitViewer(targetContainer, color, token);
      await viewerVisible;
      onVisible?.();
      _scrollSplitViewerIntoView(viewer);
    }
    pushNotification({
      type: 'error',
      message: 'Could not read PDF',
      detail: err.message || 'Preview failed.',
    });
  }
}

// ─── PDF THUMBNAIL ────────────────────────────────────────────────────────────

/**
 * Show the PDF thumbnail inside the drop zone.
 * Uses the real first-page JPEG from the backend when available,
 * falls back to a static file icon if the backend couldn't render it.
 * @param {HTMLElement} zone
 * @param {File}        file
 * @param {string}      color
 * @param {string|null} dataUri
 */
function _showPdfThumbnail(zone, file, color, dataUri) {
  const old = zone.querySelector('.dz-pdf-thumb-wrap');
  if (old) old.remove();

  const thumbContent = dataUri
    ? `<img class="dz-pdf-thumb-img" src="${dataUri}" alt="PDF preview" draggable="false" />`
    : `<svg class="dz-pdf-thumb-icon" viewBox="0 0 90 116" xmlns="http://www.w3.org/2000/svg">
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

  const wrap = document.createElement('div');
  wrap.className = 'dz-pdf-thumb-wrap';
  wrap.innerHTML = `
    <div class="dz-pdf-thumb-card">
      <div class="dz-pdf-thumb-frame" style="border: 2px solid ${color}; box-shadow: 0 4px 18px rgba(0,0,0,0.45);">
        ${thumbContent}
      </div>
      <button class="dz-pdf-thumb-remove" title="Remove file" style="--thumb-color:${color}" aria-label="Remove file">&#x2715;</button>
    </div>
    <span class="dz-pdf-thumb-name">${_escHtml(file.name)}</span>`;

  zone.classList.add('dz-has-thumb');
  zone.appendChild(wrap);

  wrap.querySelector('.dz-pdf-thumb-remove').addEventListener('click', (e) => {
    e.stopPropagation();
    removeSplitPanel();
    resetZoneContent(zone);
    import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
      const t = getActiveTool();
      if (t && _updateDropZoneForTool) _updateDropZoneForTool(t);
    }).catch(() => {});
  });
}

// ─── SCAN FLOW ────────────────────────────────────────────────────────────────

/**
 * Called when a file is picked while Split tool is active.
 * Scans the PDF for page count then reveals the info panel.
 * @param {File} file
 */
export async function handleSplitFilePicked(file) {
  if (!file || !(file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf')) {
    pushNotification({
      type: 'warning',
      message: 'Invalid File Format. Please select a valid PDF file.'
    });
    return;
  }

  const tool  = getActiveTool();
  const color = tool ? (tool.color || '#E8924A') : '#E8924A';
  const zone  = document.getElementById('drop-zone');

  removeSplitPanel();
  const scanToken = ++_scanToken;
  _loadingToolId = tool?.id || null;
  showScanProgress(zone, color, 'Preparing PDF pages…', tool?.id);

  // Fire page-count + thumbnail renders in parallel — same file, two FormData objects
  const fd1 = new FormData();
  fd1.append('file', file);
  const fd2 = new FormData();
  fd2.append('file', file);

  let pageCount = null;
  let thumbnailDataUri = null;
  try {
    const [countRes, thumbRes] = await Promise.all([
      fetch(`${BACKEND}/api/pdf/page-count`, { method: 'POST', body: fd1 }).catch(() => null),
      fetch(`${BACKEND}/api/pdf/thumbnail`,  { method: 'POST', body: fd2 }).catch(() => null),
    ]);

    if (countRes && countRes.ok) {
      const countJson = await countRes.json();
      pageCount = countJson.page_count;
      if (thumbRes && thumbRes.ok) {
        const thumbJson = await thumbRes.json();
        thumbnailDataUri = thumbJson.thumbnail || null;
      }
    }
  } catch (err) {
    pageCount = null;
  }
  if (scanToken !== _scanToken) return;

  if (!pageCount) {
    try {
      const offlineInfo = await getOfflinePdfInfo(file, 0.5);
      if (scanToken !== _scanToken) return;
      pageCount = offlineInfo.pageCount || 1;
      thumbnailDataUri = offlineInfo.thumbnail || null;
    } catch (offlineErr) {
      if (scanToken !== _scanToken) return;
      _loadingToolId = null;
      showError(zone, `Could not read PDF: ${offlineErr.message}`, tool?.id);
      return;
    }
  }

  // Store file for later submission
  _splitFile      = file;
  _splitPageCount = pageCount;
  _splitBaseName  = file.name.replace(/\.[^.]+$/, '');

  _showSplitPanel(pageCount, color);
  let scanCleared = false;
  const clearScan = () => {
    if (scanCleared || scanToken !== _scanToken) return;
    scanCleared = true;
    _loadingToolId = null;
    resetZoneContent(zone);
    _showPdfThumbnail(zone, file, color, thumbnailDataUri);
  };
  await _openSplitViewer(file, color, clearScan);
  clearScan();
}

// ─── SPLIT SUBMIT ─────────────────────────────────────────────────────────────

async function _submitSplitFile(file, fromVal, toVal, customParts = null) {
  const tool = getActiveTool();
  if (!tool) return;

  const zone  = document.getElementById('drop-zone');
  const color = tool.color || '#E8924A';

  // Close the page grid viewer if open and scroll smoothly to top (matches rotate.js)
  _closeSplitViewer();
  document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });

  // Hide the panel while processing
  const panel = document.getElementById('split-info-panel');
  if (panel) panel.classList.add('split-info-panel--submitting');

  const partsToUse = Array.isArray(customParts) && customParts.length > 0
    ? customParts
    : ((!fromVal && !toVal) ? _getValidParts() : []);

  const fd = new FormData();
  fd.append('file', file);
  if (partsToUse.length > 0) {
    fd.append('parts', JSON.stringify(partsToUse));
  } else {
    if (fromVal) fd.append('start_page', parseInt(fromVal, 10));
    if (toVal)   fd.append('end_page',   parseInt(toVal,   10));
    // No manual range → send the auto-detected chunk size so the backend uses it
    if (!fromVal && !toVal) {
      fd.append('chunk_size', autoChunkSize(_splitPageCount));
    }
  }

  // Show progress inside drop zone
  showProgress(zone, 0, color, 'Processing…', tool.id);

  // Register job immediately so bar appears if user switches tools during upload
  const baseName = _splitBaseName || 'document';
  const earlyFilename = `${baseName}_split_pdfs.zip`;
  const clientJobKey = setBgJob({ jobId: null, tool, filename: earlyFilename, progress: 5, state: 'submitting', sse: null });

  let jobId;
  try {
    const res  = await fetch(`${BACKEND}/api/pdf/split`, { method: 'POST', body: fd });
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
    showError(zone, `Upload failed: ${err.message}`, tool.id);
    if (panel) panel.classList.remove('split-info-panel--submitting');
    clearBgJob(clientJobKey);
    return;
  }

  // ── Subscribe to SSE progress ──────────────────────────────────────────────
  const sse = new EventSource(`${BACKEND}/api/progress/${jobId}`);
  let  lastPct = 0;

  // Upgrade from 'submitting' to 'running' now that we have a real jobId + SSE
  setBgJob({ jobId, tool, filename: earlyFilename, progress: 10, state: 'running', sse });

  sse.onmessage = (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    const { state, progress, error } = data;
    const pct = typeof progress === 'number' ? progress : lastPct;
    lastPct   = pct;

    const bg = getBgJob(jobId);
    if (bg && bg.jobId === jobId) {
      bg.progress = Math.max(10, Math.min(100, pct));
      bg.state    = state === 'done' ? 'done' : (state === 'error' ? 'error' : 'running');
      if (data.filename) bg.filename = `${_splitBaseName || baseName}_${data.filename}`;
      syncBgJobBar();
    }

    if (state === 'running' || state === 'pending') {
      const displayPct = Math.max(10, Math.min(90, pct));
      updateProgress(zone, displayPct, color, tool.id);
      return;
    }

    sse.close();

    if (state === 'done') {
      updateProgress(zone, 100, color, tool.id);
      // Capture base name before removeSplitPanel clears it
      const currentBase = _splitBaseName || baseName;
      // Remove the split panel on success
      if (getActiveTool()?.id === tool.id) {
        removeSplitPanel();
      }
      // Build filename: original PDF base name + "_split_pages.zip"
      const dlName = data.filename
        ? `${currentBase}_${data.filename}`
        : `${currentBase}_split_pdfs.zip`;
      // onReset: after save, clear split state and re-apply tool appearance
      const onReset = () => {
        removeSplitPanel();
        const activeTool = getActiveTool();
        if (activeTool) {
          import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
            if (_updateDropZoneForTool) _updateDropZoneForTool(activeTool);
          }).catch(() => {});
        }
      };
      setTimeout(() => showDownload(zone, dlName, jobId, color, onReset, tool.id), 200);
      if (getActiveTool()?.id === tool.id) {
        document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (state === 'error') {
      showError(zone, error || 'Processing failed. Please try again.', tool.id);
      if (panel) panel.classList.remove('split-info-panel--submitting');
    }
  };

  sse.onerror = () => {
    sse.close();
    showError(zone, 'Lost connection to backend. Is the server running?', tool.id);
    if (panel) panel.classList.remove('split-info-panel--submitting');
  };
}
