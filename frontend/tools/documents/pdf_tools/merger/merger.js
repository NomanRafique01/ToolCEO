/**
 * tools/documents/pdf_tools/merger/merger.js
 *
 * Self-contained Merger tool module.
 * Owns all merge-specific state, file queue, thumbnail rendering,
 * drag-to-reorder, and submission logic.
 *
 * Exports:
 *   handleMergeFilesPicked(files)  – call when files are chosen while Merge is active
 *   removeMergePanel()             – tear down the panel (tool change / reset)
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
  syncToolbarAddButton,
} from '../../../shared/progress.js';
import { getOfflinePdfInfo } from '../../../shared/pdfRenderer.js';

const BACKEND = 'http://127.0.0.1:8765';

// ─── MODULE STATE ─────────────────────────────────────────────────────────────

/** @type {{ file: File, pageCount: number, thumbnail: string|null }[]} */
let _queue = [];   // ordered list of files in the merge sequence
let _scanJobs = [];
let _scanKeys = new Set();
let _scanPromise = null;
let _scanController = null;
let _scanGeneration = 0;
let _scanTotal = 0;
let _scanProcessed = 0;

document.addEventListener('progress-cancelled', (event) => {
  if (event.detail?.toolId === 'merge') removeMergePanel();
});

function _mergeFileKey(file) {
  return `${file.name}::${file.size}`;
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function _escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── PUBLIC: TEARDOWN ─────────────────────────────────────────────────────────

/** Remove the merge queue panel (and all thumbnail slots) from the DOM. */
export function removeMergePanel() {
  _scanGeneration += 1;
  _scanController?.abort();
  _scanController = null;
  _scanJobs = [];
  _scanKeys.clear();
  _scanPromise = null;
  _scanTotal = 0;
  _scanProcessed = 0;

  const panel = document.getElementById('merge-queue-panel');
  if (panel) panel.remove();

  const zone = document.getElementById('drop-zone');
  if (zone) {
    const scanWrap = zone.querySelector('.dz-progress-wrap[data-tool-id="merge"]');
    if (scanWrap?.querySelector('.dz-ring-fill--indeterminate')) scanWrap.remove();
    zone.classList.remove('dz-state-scanning', 'dz-merge-scanning');
    const toolbar = zone.querySelector('.dz-queue-toolbar');
    if (toolbar) toolbar.remove();
    const strip = zone.querySelector('.dz-merge-thumb-strip');
    if (strip) strip.remove();
    zone.classList.remove('dz-has-merge-thumbs');
  }

  _queue = [];
}

// ─── THUMBNAIL STRIP (inside drop zone) ───────────────────────────────────────

/**
 * Rebuild the thumbnail strip inside the drop zone from `_queue`.
 * Cards are left→right in queue order. Each card has:
 *   - ordinal badge (1, 2, 3 …)
 *   - thumbnail image (or fallback PDF icon)
 *   - filename label
 *   - remove (×) button
 * Cards are draggable for reordering.
 */
function _renderThumbStrip({ progressive = false } = {}) {
  const zone = document.getElementById('drop-zone');
  if (!zone) return;

  const tool  = getActiveTool();
  const color = tool ? (tool.color || '#FF6B6B') : '#FF6B6B';

  if (_queue.length === 0) {
    const oldToolbar = zone.querySelector('.dz-queue-toolbar');
    if (oldToolbar) oldToolbar.remove();
    const oldStrip = zone.querySelector('.dz-merge-thumb-strip');
    if (oldStrip) oldStrip.remove();
    zone.classList.remove('dz-has-merge-thumbs');
    return;
  }

  zone.classList.add('dz-has-merge-thumbs');

  const totalPages = _queue.reduce((s, it) => s + (it.pageCount || 1), 0);

  // Queue Toolbar at the top of the drop zone - update in-place if exists
  let toolbar = zone.querySelector('.dz-queue-toolbar');
  if (toolbar) {
    const countPill = toolbar.querySelector('.dz-queue-count-pill');
    if (countPill) {
      countPill.textContent = `${_queue.length} ${_queue.length === 1 ? 'PDF' : 'PDFs'}`;
      countPill.style.background = color;
    }
    const infoText = toolbar.querySelector('.dz-queue-info-text');
    if (infoText) {
      infoText.textContent = `${totalPages} pages total · Drag PDF to reorder`;
    }
  } else {
    toolbar = document.createElement('div');
    toolbar.className = 'dz-queue-toolbar';
    toolbar.innerHTML = `
      <div class="dz-queue-toolbar-left">
        <span class="dz-queue-count-pill" style="background:${color}; color:#0A1F1C">
          ${_queue.length} ${_queue.length === 1 ? 'PDF' : 'PDFs'}
        </span>
        <span class="dz-queue-info-text">
          ${totalPages} pages total · Drag PDF to reorder
        </span>
      </div>
      <div class="dz-queue-toolbar-actions">
        <button type="button" class="dz-queue-add-btn" id="dz-merge-toolbar-add" title="Add more PDFs" style="color:${color}; border-color:color-mix(in srgb, ${color} 35%, transparent); background:color-mix(in srgb, ${color} 12%, transparent)">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M8 2v12M2 8h12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
          Add PDF
        </button>
        <button type="button" class="dz-queue-clear-btn" id="dz-merge-toolbar-clear" title="Clear all PDFs">
          Clear All
        </button>
      </div>
    `;

    toolbar.querySelector('#dz-merge-toolbar-add').addEventListener('click', (e) => {
      e.stopPropagation();
      const inp = document.getElementById('file-input');
      if (inp) { inp.multiple = true; inp.accept = '.pdf,application/pdf'; inp.click(); }
    });

      toolbar.querySelector('#dz-merge-toolbar-clear').addEventListener('click', (e) => {
      e.stopPropagation();
      removeMergePanel();
      const z = document.getElementById('drop-zone');
      if (z) {
        resetZoneContent(z);
        import('../../../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
          const t = getActiveTool();
          if (t && _updateDropZoneForTool) _updateDropZoneForTool(t);
        }).catch(() => {});
      }
      import('../../../../scripts/mobileTransferModal.js').then(({ notifyDesktopClearAll }) => {
        notifyDesktopClearAll?.();
      }).catch(() => {});
    });

    zone.appendChild(toolbar);
  }

  // Replace the strip node so repeated scans never stack drag listeners.
  const previousStrip = zone.querySelector('.dz-merge-thumb-strip');
  const strip = document.createElement('div');
  strip.className = 'dz-merge-thumb-strip';
  if (previousStrip) previousStrip.replaceWith(strip);
  else zone.appendChild(strip);

  if (progressive) return _renderThumbCardsAcrossFrames(strip, toolbar, color);

  const cards = document.createDocumentFragment();
  _queue.forEach((item, idx) => cards.appendChild(_buildThumbCard(item, idx, color)));
  strip.appendChild(cards);
  _finishThumbStrip(strip, toolbar, color);
}

async function _renderThumbCardsAcrossFrames(strip, toolbar, color) {
  const cards = document.createDocumentFragment();
  for (let idx = 0; idx < _queue.length; idx += 1) {
    cards.appendChild(_buildThumbCard(_queue[idx], idx, color));
    if ((idx + 1) % 8 === 0 && idx + 1 < _queue.length) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }
  strip.appendChild(cards);
  _finishThumbStrip(strip, toolbar, color);
}

function _finishThumbStrip(strip, toolbar, color) {
  // "Add more" card at the end of the strip
  const addBtn = document.createElement('button');
  addBtn.className = 'dz-merge-add-btn';
  addBtn.title = 'Add more PDFs';
  addBtn.style.setProperty('--merge-color', color);
  addBtn.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <line x1="10" y1="4" x2="10" y2="16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="4" y1="10" x2="16" y2="10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    </svg>
    <span>Add PDF</span>`;
  addBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const inp = document.getElementById('file-input');
    if (inp) { inp.multiple = true; inp.accept = '.pdf,application/pdf'; inp.click(); }
  });
  strip.appendChild(addBtn);

  // Wire drag-and-drop reorder on the new strip
  _initDragReorder(strip, color);
  syncToolbarAddButton(strip, toolbar.querySelector('#dz-merge-toolbar-add'), _queue.length);
}

// ─── SINGLE CARD BUILDER ──────────────────────────────────────────────────────

function _buildThumbCard(item, idx, color) {
  const card = document.createElement('div');
  card.className = 'dz-merge-card';
  card.dataset.idx = String(idx);
  card.draggable = true;
  card.style.setProperty('--merge-color', color);

  const thumbContent = item.thumbnail
    ? `<img class="dz-merge-thumb-img" src="${item.thumbnail}"
            alt="Page 1 of ${_escHtml(item.file.name)}" draggable="false"/>`
    : `<svg class="dz-merge-thumb-fallback" viewBox="0 0 90 116" xmlns="http://www.w3.org/2000/svg">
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

  const shortName = item.file.name.length > 18
    ? item.file.name.slice(0, 15) + '…'
    : item.file.name;

  card.innerHTML = `
    <span class="dz-merge-ordinal" aria-label="Position ${idx + 1}">${idx + 1}</span>
    <div class="dz-merge-thumb-frame" style="border-color:${color}">
      ${thumbContent}
    </div>
    <div class="dz-merge-drag-hint" aria-hidden="true">
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
        <circle cx="3" cy="3" r="1" fill="currentColor"/>
        <circle cx="7" cy="3" r="1" fill="currentColor"/>
        <circle cx="3" cy="7" r="1" fill="currentColor"/>
        <circle cx="7" cy="7" r="1" fill="currentColor"/>
      </svg>
    </div>
    <span class="dz-merge-card-name" title="${_escHtml(item.file.name)}">${_escHtml(shortName)}</span>
    <span class="dz-merge-page-count">${item.pageCount} pg</span>
    <button class="dz-merge-card-remove" title="Remove this file"
            aria-label="Remove ${_escHtml(item.file.name)}">&#x2715;</button>`;

  // Remove button
  card.querySelector('.dz-merge-card-remove').addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    _queue.splice(idx, 1);
    _renderThumbStrip();
    _renderMergePanel();
  });

  return card;
}

// ─── DRAG-TO-REORDER ──────────────────────────────────────────────────────────

function _initDragReorder(strip, color) {
  let _dragSrcIdx      = -1;
  let _scrollRaf       = null;
  let _lockedScrollTop = null;
  let _isCardDragging  = false;
  let _pinRaf          = null;

  function _onWheelDuringDrag(e) {
    if (_isCardDragging) {
      e.preventDefault();
    }
  }

  // Lock / unlock the outer scrollable container (#main-content).
  // We pin scrollTop in place without touching overflowY, so the scrollbar
  // never disappears, the drop-zone width never shifts, and the window
  // never scrolls/jumps to the top while reordering.
  function _lockMainScroll() {
    const mc = document.getElementById('main-content');
    if (!mc) return;
    _lockedScrollTop = mc.scrollTop;
    _isCardDragging  = true;

    // Attach synchronous scroll-clamping listener if not already bound
    if (!mc._dzScrollLockBound) {
      mc._dzScrollLockBound = true;
      mc.addEventListener('scroll', () => {
        if (_isCardDragging && _lockedScrollTop !== null) {
          if (mc.scrollTop !== _lockedScrollTop) {
            mc.scrollTop = _lockedScrollTop;
          }
        }
      }, { passive: false });
    }

    // Continuously clamp scrollTop via requestAnimationFrame during drag
    function _pinFrame() {
      if (!_isCardDragging) return;
      if (mc.scrollTop !== _lockedScrollTop) {
        mc.scrollTop = _lockedScrollTop;
      }
      _pinRaf = requestAnimationFrame(_pinFrame);
    }
    _pinRaf = requestAnimationFrame(_pinFrame);

    window.addEventListener('wheel', _onWheelDuringDrag, { passive: false });
  }

  function _unlockMainScroll() {
    _isCardDragging = false;
    if (_pinRaf !== null) {
      cancelAnimationFrame(_pinRaf);
      _pinRaf = null;
    }
    window.removeEventListener('wheel', _onWheelDuringDrag);
    const mc = document.getElementById('main-content');
    if (mc && _lockedScrollTop !== null) {
      mc.scrollTop = _lockedScrollTop;
    }
    _lockedScrollTop = null;
  }

  // Flag / unflag the drop zone during card drag so dropzone.js skips
  // adding/removing 'drag-active' class (which causes unnecessary reflow).
  function _lockDropZone() {
    const zone = document.getElementById('drop-zone');
    if (zone) zone.dataset.cardDragging = '1';
  }
  function _unlockDropZone() {
    const zone = document.getElementById('drop-zone');
    if (zone) delete zone.dataset.cardDragging;
  }

  // ── Controlled edge-scroll during drag ──────────────────────────────────────
  // The browser's native drag-scroll causes the strip to jump erratically.
  // We implement smooth edge-scroll ONLY if the strip actually has overflow.
  function _stopScrollRaf() {
    if (_scrollRaf !== null) { cancelAnimationFrame(_scrollRaf); _scrollRaf = null; }
  }

  function _edgeScroll(clientY) {
    _stopScrollRaf();
    if (strip.scrollHeight <= strip.clientHeight) return;

    const rect      = strip.getBoundingClientRect();
    const ZONE      = 60;   // px from edge to activate scroll
    const MAX_SPEED = 8;    // px per frame at the very edge

    function _frame() {
      const distTop = clientY - rect.top;
      const distBot = rect.bottom - clientY;
      let delta = 0;
      if (distTop < ZONE && distTop > 0)  delta = -MAX_SPEED * (1 - distTop / ZONE);
      if (distBot < ZONE && distBot > 0)  delta =  MAX_SPEED * (1 - distBot / ZONE);
      if (delta !== 0 && strip.scrollHeight > strip.clientHeight) {
        strip.scrollTop += delta;
        _scrollRaf = requestAnimationFrame(_frame);
      }
    }
    _scrollRaf = requestAnimationFrame(_frame);
  }

  // Prevent dragover from bubbling up to drop-zone
  strip.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    _edgeScroll(e.clientY);
  }, { passive: false });

  strip.addEventListener('dragleave', (e) => {
    if (!strip.contains(e.relatedTarget)) _stopScrollRaf();
  });

  strip.addEventListener('dragend', () => { _stopScrollRaf(); _unlockMainScroll(); _unlockDropZone(); });
  strip.addEventListener('drop',    () => { _stopScrollRaf(); _unlockMainScroll(); _unlockDropZone(); });

  // ── Per-card drag handlers ──────────────────────────────────────────────────
  strip.querySelectorAll('.dz-merge-card').forEach((card) => {
    card.addEventListener('dragstart', (e) => {
      _dragSrcIdx = parseInt(card.dataset.idx, 10);
      card.classList.add('dz-merge-card--dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(_dragSrcIdx));
      _lockDropZone();
      _lockMainScroll();
    });

    card.addEventListener('dragend', () => {
      card.classList.remove('dz-merge-card--dragging');
      strip.querySelectorAll('.dz-merge-card--drag-over')
           .forEach((c) => c.classList.remove('dz-merge-card--drag-over'));
      _stopScrollRaf();
      _unlockMainScroll();
      _unlockDropZone();
    });

    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();    // stop bubbling to drop-zone
      e.dataTransfer.dropEffect = 'move';
      strip.querySelectorAll('.dz-merge-card--drag-over')
           .forEach((c) => c.classList.remove('dz-merge-card--drag-over'));
      card.classList.add('dz-merge-card--drag-over');
      _edgeScroll(e.clientY);
    });

    card.addEventListener('dragleave', () => {
      card.classList.remove('dz-merge-card--drag-over');
    });

    card.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      _stopScrollRaf();
      _unlockMainScroll();
      _unlockDropZone();

      strip.querySelectorAll('.dz-merge-card--drag-over')
           .forEach((c) => c.classList.remove('dz-merge-card--drag-over'));

      const targetIdx = parseInt(card.dataset.idx, 10);
      if (_dragSrcIdx === targetIdx || _dragSrcIdx < 0) {
        _dragSrcIdx = -1;
        return;
      }

      // Swap _queue positions without shifting other items
      [_queue[_dragSrcIdx], _queue[targetIdx]] = [_queue[targetIdx], _queue[_dragSrcIdx]];

      // Swap the DOM card nodes in-place without destroying/recreating anything
      const cards = Array.from(strip.querySelectorAll('.dz-merge-card'));
      const srcCard = cards[_dragSrcIdx];
      const tgtCard = cards[targetIdx];
      if (srcCard && tgtCard) {
        const placeholder = document.createTextNode('');
        srcCard.before(placeholder);
        tgtCard.before(srcCard);
        placeholder.replaceWith(tgtCard);
        strip.querySelectorAll('.dz-merge-card').forEach((c, idx) => {
          c.dataset.idx = String(idx);
          const ord = c.querySelector('.dz-merge-ordinal');
          if (ord) {
            ord.textContent = String(idx + 1);
            ord.setAttribute('aria-label', `Position ${idx + 1}`);
          }
        });
      }
      _dragSrcIdx = -1;
    });
  });
}



// ─── MERGE PANEL (below drop zone) ────────────────────────────────────────────

/** Build / rebuild the merge action panel beneath the drop zone. */
function _renderMergePanel() {
  const existing = document.getElementById('merge-queue-panel');
  if (existing) existing.remove();

  if (_queue.length < 1) return;

  const tool  = getActiveTool();
  const color = tool ? (tool.color || '#FF6B6B') : '#FF6B6B';

  const heroCard = document.querySelector('.hero-card');
  if (!heroCard) return;

  const panel = document.createElement('div');
  panel.id = 'merge-queue-panel';
  panel.className = 'merge-queue-panel';
  panel.style.setProperty('--merge-color', color);

  const canMerge   = _queue.length >= 2;

  panel.innerHTML = `
    ${!canMerge ? `
    <div class="mqp-hint" id="mqp-hint">
      <span style="color:#F87171">Add at least one more PDF to merge.</span>
    </div>` : ''}

    <div class="mqp-actions">
      <input class="mqp-filename-input" id="mqp-filename-input"
             type="text" placeholder="Output filename (optional)"
             value="${_queue.length > 0 ? _queue[0].file.name.replace(/\.pdf$/i, '') + '_merged' : 'merged'}" maxlength="120" spellcheck="false"/>
      <span class="mqp-filename-ext">.pdf</span>
      <button class="mqp-merge-btn${canMerge ? '' : ' mqp-merge-btn--disabled'}"
              id="mqp-merge-btn" ${canMerge ? '' : 'disabled'}>
        Merge PDFs
      </button>
    </div>`;

  heroCard.appendChild(panel);

  // Animate in
  requestAnimationFrame(() => panel.classList.add('merge-queue-panel--visible'));

  // "Merge PDFs"
  panel.querySelector('#mqp-merge-btn').addEventListener('click', () => {
    if (_queue.length < 2) return;
    const nameInput = panel.querySelector('#mqp-filename-input');
    const outName   = (nameInput ? nameInput.value.trim() : '') || 'merged';
    // Scroll the main content area back to the top before processing
    const mainContent = document.getElementById('main-content');
    if (mainContent) mainContent.scrollTop = 0;
    _submitMerge(outName);
  });
}

// ─── SCAN FLOW ────────────────────────────────────────────────────────────────

/**
 * Called when files are picked while the Merge tool is active.
 * Scans each new PDF (page count + thumbnail) then adds them to the queue.
 * @param {FileList|File[]} files
 */
export async function handleMergeFilesPicked(files) {
  const tool  = getActiveTool();
  const color = tool ? (tool.color || '#FF6B6B') : '#FF6B6B';
  const zone  = document.getElementById('drop-zone');

  // Filter to PDFs only
  const allFiles = Array.from(files);
  const pdfs = allFiles.filter(
    (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
  );

  if (pdfs.length < allFiles.length) {
    pushNotification({
      type: 'warning',
      message: 'Invalid File Format. Please select a valid PDF file.'
    });
  }

  if (pdfs.length === 0) {
    return;
  }

  // Deduplicate against both completed files and files already being scanned.
  const existing = new Set(_queue.map((item) => _mergeFileKey(item.file)));
  const newPdfs = pdfs.filter((file) => {
    const key = _mergeFileKey(file);
    if (existing.has(key) || _scanKeys.has(key)) return false;
    existing.add(key);
    return true;
  });

  // All picked files were already in the queue — silently ignore.
  if (newPdfs.length === 0) return;

  for (const file of newPdfs) {
    _scanKeys.add(_mergeFileKey(file));
    _scanJobs.push(file);
  }
  _scanTotal += newPdfs.length;

  if (!_scanPromise) {
    const generation = _scanGeneration;
    showScanProgress(zone, color, `Scanning 1 of ${_scanTotal}…`, tool?.id, { preserveContent: true });
    zone?.classList.add('dz-merge-scanning');
    _scanPromise = _drainMergeScanQueue(generation, zone).finally(() => {
      if (_scanGeneration === generation) _scanPromise = null;
    });
  } else {
    _updateMergeScanLabel(zone);
  }

  return _scanPromise;
}

function _updateMergeScanLabel(zone) {
  const label = zone?.querySelector('.dz-progress-label');
  if (label) {
    label.textContent = `Scanning ${Math.min(_scanProcessed + 1, _scanTotal)} of ${_scanTotal}…`;
  }
}

function _yieldScanFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(resolve);
    else setTimeout(resolve, 0);
  });
}

async function _scanMergeFile(file, generation) {
  let pageCount = null;
  let thumbnail = null;
  const controller = new AbortController();
  _scanController = controller;

  try {
    const timer = setTimeout(() => controller.abort(), 3000);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${BACKEND}/api/pdf/merger/info`, {
      method: 'POST',
      body: fd,
      signal: controller.signal,
    }).catch(() => null);
    clearTimeout(timer);

    if (res && res.ok) {
      const data = await res.json().catch(() => null);
      if (data) {
        pageCount = data.page_count || null;
        thumbnail = data.thumbnail || null;
      }
    }
  } catch (_) {}

  if (generation !== _scanGeneration) {
    if (_scanController === controller) _scanController = null;
    return { pageCount: 1, thumbnail: null };
  }

  if (!pageCount || !thumbnail) {
    let timeoutId;
    try {
      const offlinePromise = getOfflinePdfInfo(file, 0.5);
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('timeout')), 3000);
      });
      const offlineInfo = await Promise.race([offlinePromise, timeoutPromise]);
      if (!pageCount) pageCount = offlineInfo.pageCount || 1;
      if (!thumbnail) thumbnail = offlineInfo.thumbnail || null;
    } catch (_) {
    } finally {
      clearTimeout(timeoutId);
    }
  }

  if (_scanController === controller) _scanController = null;
  return { pageCount: pageCount || 1, thumbnail };
}

async function _drainMergeScanQueue(generation, zone) {
  try {
    while (generation === _scanGeneration) {
      while (_scanJobs.length > 0 && generation === _scanGeneration) {
        const file = _scanJobs.shift();
        _updateMergeScanLabel(zone);
        await _yieldScanFrame();

        const info = await _scanMergeFile(file, generation);
        if (generation !== _scanGeneration) return;

        _queue.push({ file, ...info });
        _scanKeys.delete(_mergeFileKey(file));
        _scanProcessed += 1;
        const label = zone?.querySelector('.dz-progress-label');
        if (label) label.textContent = `Scanning ${Math.min(_scanProcessed, _scanTotal)} of ${_scanTotal}…`;
        await _yieldScanFrame();
      }

      if (generation !== _scanGeneration) return;

      // Keep the spinner alive while large thumbnail queues are assembled in small frame-sized slices.
      await _renderThumbStrip({ progressive: true });
      if (generation !== _scanGeneration) return;
      if (_scanJobs.length > 0) continue;

      _renderMergePanel();
      const scanWrap = zone?.querySelector('.dz-progress-wrap[data-tool-id="merge"]');
      if (scanWrap?.querySelector('.dz-ring-fill--indeterminate')) scanWrap.remove();
      zone?.classList.remove('dz-state-scanning', 'dz-merge-scanning');
      _scanKeys.clear();
      _scanTotal = 0;
      _scanProcessed = 0;
      return;
    }
  } catch (err) {
    console.error('PDF scanning encountered an issue:', err);
    if (generation === _scanGeneration) {
      _renderThumbStrip();
      _renderMergePanel();
      const scanWrap = zone?.querySelector('.dz-progress-wrap[data-tool-id="merge"]');
      if (scanWrap?.querySelector('.dz-ring-fill--indeterminate')) scanWrap.remove();
      zone?.classList.remove('dz-state-scanning', 'dz-merge-scanning');
      _scanKeys.clear();
      _scanTotal = 0;
      _scanProcessed = 0;
    }
  }
}

// ─── SUBMIT ───────────────────────────────────────────────────────────────────

async function _submitMerge(outputFilename) {
  const tool = getActiveTool();
  if (!tool) return;

  const zone  = document.getElementById('drop-zone');
  const color = tool.color || '#FF6B6B';

  // Remove toolbar, thumbnail strip and merge panel immediately — restore zone to original size
  const toolbar = zone ? zone.querySelector('.dz-queue-toolbar') : null;
  if (toolbar) toolbar.remove();
  const strip = zone ? zone.querySelector('.dz-merge-thumb-strip') : null;
  if (strip) strip.remove();
  if (zone) zone.classList.remove('dz-has-merge-thumbs');

  const panel = document.getElementById('merge-queue-panel');
  if (panel) panel.remove();

  // Build multipart form data
  const fd = new FormData();
  _queue.forEach((item) => fd.append('files', item.file));
  fd.append('output_filename', outputFilename);
  fd.append('passwords', JSON.stringify(_queue.map(() => '')));

  // Show progress ring
  showProgress(zone, 0, color, 'Merging…', tool.id);

  // Register job immediately so bar appears if user switches tools during upload
  const earlyFilename = `${outputFilename}.pdf`;
  const clientJobKey = setBgJob({ jobId: null, tool, filename: earlyFilename, progress: 5, state: 'submitting', sse: null });

  // POST to backend
  let jobId;
  try {
    const res  = await fetch(`${BACKEND}/api/pdf/merger/merge`, { method: 'POST', body: fd });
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
    clearBgJob(clientJobKey);
    return;
  }

  // Subscribe to SSE progress
  const sse    = new EventSource(`${BACKEND}/api/progress/${jobId}`);
  let lastPct  = 0;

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

      const dlName = data.filename || `${outputFilename}.pdf`;

      const onReset = () => {
        removeMergePanel();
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
      showError(zone, error || 'Merge failed. Please try again.', tool.id);
    }
  };

  sse.onerror = () => {
    sse.close();
    showError(zone, 'Lost connection to backend. Is the server running?', tool.id);
  };
}
