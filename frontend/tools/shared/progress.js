/**
 * tools/shared/progress.js
 *
 * Shared drop-zone overlay helpers used by all tools.
 * Provides: progress ring, scan ring, download card, error display.
 *
 * These were previously private functions inside dropzone.js.
 * Extracting them here lets each tool module import and reuse them
 * without duplicating code.
 *
 * Exports (all named):
 *   buildRingWrap(color, pct, label, indeterminate)
 *   showProgress(zone, pct, color, label)
 *   showScanProgress(zone, color)
 *   updateProgress(zone, pct, color)
 *   resetZoneContent(zone)
 *   resetAfterSave(zone)
 *   showDownload(zone, filename, jobId, color)
 *   showError(zone, message)
 *   escHtml(str)
 */

import { clearBgJob, getActiveTool, getBgJob, getBgJobForTool, setBgJob } from '../../scripts/toolstate.js';
import { pushNotification } from '../../scripts/notificationStore.js';
import { buildConversionMeta } from '../../scripts/historyTracker.js';
import { captureToolDropZoneSnapshot, clearToolFileState, shouldSuppressRestoreScan } from '../../scripts/fileState.js';
import { smoothScrollTo } from '../../scripts/smoothScroll.js';

const BACKEND = 'http://127.0.0.1:8765';

// ── ZIP Extract Router (injected by navigation.js to avoid circular import) ───
let _zipExtractRouter = null;
/**
 * Injected by navigation.js on app init.
 * @param {function(File): void} fn
 */
export function setZipExtractRouter(fn) { _zipExtractRouter = fn; }

function _buildZipExtractMeta(filename, blob) {
  return {
    ...buildConversionMeta({ outputFilename: filename }),
    output_filename: filename,
    output_format:   'zip',
    file_size_bytes: blob?.size ?? null,
  };
}

function forgetDownloadOwnerFiles(toolId) {
  const activeTool = getActiveTool();
  const ownerToolId = toolId || activeTool?.id;
  if (ownerToolId) clearToolFileState(ownerToolId);
}

// ── Ring geometry constants ──────────────────────────────────────────────────

const _RING_R    = 40;
const _RING_CIRC = 2 * Math.PI * _RING_R;   // ≈ 251.3

// ─── UTILITY ─────────────────────────────────────────────────────────────────

export function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── ZONE RESET ───────────────────────────────────────────────────────────────

/** Remove any progress / download / error overlay from inside the zone. */
export function resetZoneContent(zone) {
  if (!zone) return;
  zone.querySelectorAll(
    '.dz-progress-wrap, .dz-download-wrap, .dz-error-wrap, .dz-pdf-thumb-wrap, .dz-compress-thumb-wrap, .dz-encrypt-thumb-wrap, .dz-merge-thumb-strip, .dz-queue-toolbar, .dz-pdf-word-thumb-wrap, .dz-pdf-excel-thumb-wrap, .dz-pdf-html-thumb-wrap, .dz-pdf-txt-thumb-wrap, .dz-ebook-thumb-wrap, .dz-docx-thumb-wrap, .dz-pptx-thumb-wrap, .dz-xlsx-thumb-wrap, .dz-txt-thumb-wrap, .dz-odt-thumb-wrap, .dz-csv-thumb-wrap, .dz-img-preview-wrap, .dz-jpg-thumb-strip, .dz-png-thumb-strip, .dz-webp-thumb-strip, .dz-svg-thumb-strip, .dz-archive-thumb-strip, .dz-extract-thumb-wrap, .archive-extract-done-wrap, .dz-arc-conv-thumb-wrap, .dz-inspect-thumb-wrap, .dz-split-thumb-wrap, .dz-merge-arc-strip, .dz-arc-protect-thumb-wrap, .dz-arc-duplicate-thumb-wrap, .dz-imgcmp-thumb-strip, .dz-imgpdf-thumb-strip, .dz-imgpdf-reorder-banner, .dz-jpg-reorder-banner, .dz-png-reorder-banner, .dz-svg-reorder-banner, .dz-webp-reorder-banner'
  ).forEach((el) => el.remove());
  zone.classList.remove(
    'dz-state-processing', 'dz-state-done', 'dz-state-error',
    'dz-state-scanning',   'dz-has-thumb',  'dz-has-compress-thumb',
    'dz-has-encrypt-thumb', 'dz-has-merge-thumbs', 'dz-has-pdf-word-thumb',
    'dz-has-pdf-excel-thumb', 'dz-has-pdf-html-thumb', 'dz-has-pdf-txt-thumb',
    'dz-has-ebook-thumb', 'dz-has-docx-thumb', 'dz-has-pptx-thumb', 'dz-has-xlsx-thumb',
    'dz-has-txt-thumb', 'dz-has-odt-thumb', 'dz-has-csv-thumb', 'dz-has-img-preview',
    'dz-has-jpg-thumbs', 'dz-has-png-thumbs', 'dz-has-webp-thumbs', 'dz-has-svg-thumbs',
    'dz-has-archive-thumbs', 'dz-has-extract-thumb', 'dz-has-extract-done', 'dz-has-arc-conv-thumb',
    'dz-has-inspect-thumb', 'dz-has-split-thumb', 'dz-has-merge-arc-thumbs', 'dz-has-arc-protect-thumb', 'dz-has-arc-duplicate-thumb', 'dz-has-imgcmp-thumbs',
    'dz-has-imgpdf-thumbs'
  );
}

// ─── PROGRESS RING ────────────────────────────────────────────────────────────

/** Build the circular ring SVG + centre text, returns wrap element. */
export function buildRingWrap(color, pct, label, indeterminate, toolId) {
  const offset  = indeterminate ? 0 : _RING_CIRC * (1 - pct / 100);
  const dashArr = indeterminate
    ? `${_RING_CIRC * 0.35} ${_RING_CIRC * 0.65}`
    : `${_RING_CIRC} ${_RING_CIRC}`;

  const wrap = document.createElement('div');
  wrap.className = `dz-progress-wrap${indeterminate ? ' dz-scan-active' : ''}`;
  const owner = toolId || getActiveTool()?.id;
  if (owner) wrap.dataset.toolId = owner;
  wrap.style.setProperty('--dz-ring-color', color);

  wrap.innerHTML = `
    <button class="dz-progress-cancel" type="button" title="Cancel" aria-label="Cancel conversion">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    </button>
    <svg class="dz-ring-svg" width="110" height="110" viewBox="0 0 110 110"
         xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle class="dz-ring-glow" cx="55" cy="55" r="28"/>
      <circle class="dz-ring-track" cx="55" cy="55" r="${_RING_R}"/>
      <circle class="dz-ring-fill${indeterminate ? ' dz-ring-fill--indeterminate' : ''}"
              cx="55" cy="55" r="${_RING_R}"
              stroke="${color}"
              stroke-dasharray="${dashArr}"
              stroke-dashoffset="${offset}"
              style="transform-origin:55px 55px"/>
    </svg>
    <div class="dz-ring-center">
      <span class="dz-pct">${indeterminate ? '' : `${pct}%`}</span>
      <span class="dz-progress-label">${label || 'Processing'}</span>
    </div>`;

  return wrap;
}

/** Show the circular ring progress — centred inside the drop zone. */
export function showProgress(zone, pct, color, label, toolId) {
  // Suppress progress ring when no tool is active or user is not on the owning tool's page.
  const activeTool = getActiveTool();
  if (!activeTool) return;
  if (toolId && activeTool.id !== toolId) return;

  const progressWrap = zone?.querySelector('.dz-progress-wrap');
  if (progressWrap?.dataset?.toolId && toolId && progressWrap.dataset.toolId !== toolId) {
    return;
  }

  captureToolDropZoneSnapshot(toolId || activeTool.id, zone);
  resetZoneContent(zone);
  zone.classList.add('dz-state-processing');
  const owner = toolId || activeTool?.id;
  const wrap = buildRingWrap(color, pct, label || 'Processing', false, owner);
  zone.appendChild(wrap);
  _wireCancelBtn(wrap, zone);
}

/** Show an indeterminate scanning ring — spinning arc.
 * @param {{ preserveContent?: boolean }} [options]
 */
export function showScanProgress(zone, color, label, toolId, { preserveContent = false } = {}) {
  if (shouldSuppressRestoreScan()) {
    return;
  }

  const activeTool = getActiveTool();
  if (!activeTool) return;
  if (toolId && activeTool.id !== toolId) return;

  const progressWrap = zone?.querySelector('.dz-progress-wrap');
  if (progressWrap?.dataset?.toolId && toolId && progressWrap.dataset.toolId !== toolId) {
    return;
  }
  if (!zone) return;

  const owner = toolId || activeTool.id;
  const existingScan = zone.querySelector('.dz-progress-wrap.dz-scan-active');
  if (existingScan && existingScan.dataset.toolId === owner) {
    if (label !== undefined) {
      const labelEl = existingScan.querySelector('.dz-progress-label');
      if (labelEl) labelEl.textContent = label || 'Scanning';
    }
    existingScan.style.setProperty('--dz-ring-color', color);
    existingScan.querySelector('.dz-ring-fill--indeterminate')?.setAttribute('stroke', color);
    zone.classList.add('dz-state-scanning');
    return existingScan;
  }

  if (preserveContent) {
    zone.querySelectorAll('.dz-progress-wrap, .dz-download-wrap, .dz-error-wrap').forEach((el) => el.remove());
    zone.querySelectorAll('.dz-processing-hidden').forEach((el) => el.classList.remove('dz-processing-hidden'));
    zone.classList.remove('dz-state-processing', 'dz-state-done', 'dz-state-error');
  } else {
    resetZoneContent(zone);
  }
  zone.classList.add('dz-state-scanning');
  const wrap = buildRingWrap(color, 0, label || 'Scanning', true, owner);
  zone.appendChild(wrap);
  _wireCancelBtn(wrap, zone);
  if (!preserveContent) {
    smoothScrollTo(document.getElementById('main-content'), 0, 220);
  }
}

/** Wire the cancel button inside a progress-wrap to abort the active job. */
function _wireCancelBtn(wrap, zone) {
  const btn = wrap.querySelector('.dz-progress-cancel');
  if (!btn) return;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const tool = getActiveTool();
    const ownerToolId = wrap.dataset.toolId || tool?.id;
    clearBgJob();            // closes SSE + hides bg-job bar
    if (ownerToolId) clearToolFileState(ownerToolId);
    resetZoneContent(zone);
    // Let individual tool modules react (e.g. re-show idle state)
    document.dispatchEvent(new CustomEvent('progress-cancelled', {
      detail: { restored: false, toolId: ownerToolId || null },
    }));
  });
}

/**
 * Update just the ring fill + percentage text without rebuilding the overlay.
 * @param {HTMLElement} zone
 * @param {number}      pct
 * @param {string}      color
 * @param {string}      [toolId]  When provided, silently skips the update if the
 *                                user has navigated away from that tool. This prevents
 *                                a background job from overwriting a different tool's
 *                                progress ring with its own colour/percentage.
 */
export function updateProgress(zone, pct, color, toolId) {
  if (!zone) return;
  const activeTool = getActiveTool();

  // Bail out when no tool is active or the user has navigated away from the owning tool
  if (!activeTool) return;
  if (toolId && activeTool.id !== toolId) return;

  const wrap = zone.querySelector('.dz-progress-wrap');
  if (!wrap) return;

  // If the progress wrap in the drop zone belongs to a different tool, bail out!
  const wrapToolId = wrap.dataset.toolId;
  if (wrapToolId) {
    if (toolId && wrapToolId !== toolId) return;
    if (activeTool && wrapToolId !== activeTool.id) return;
  }

  const ring  = zone.querySelector('.dz-ring-fill');
  const label = zone.querySelector('.dz-pct');
  if (ring) {
    const offset = _RING_CIRC * (1 - pct / 100);
    ring.setAttribute('stroke-dashoffset', offset);
    ring.setAttribute('stroke', color);
  }
  if (label) label.textContent = `${pct}%`;
  wrap.style.setProperty('--dz-ring-color', color);
}


// ─── AFTER-SAVE RESET ─────────────────────────────────────────────────────────

/**
 * After a successful save, wait briefly then reset the drop zone.
 * Accepts an optional `onReset` callback that is invoked after the zone
 * content is cleared — use it to clear tool-specific state (e.g. split panel)
 * and re-apply the tool-selected appearance.
 * @param {HTMLElement} zone
 * @param {Function}    [onReset]
 */
export function resetAfterSave(zone, onReset, toolId) {
  setTimeout(() => {
    const activeTool = getActiveTool();
    if (toolId && activeTool?.id !== toolId) {
      return;
    }
    resetZoneContent(zone);
    clearBgJob();
    if (typeof onReset === 'function') onReset();
  }, 1800);
}

// ─── DOWNLOAD ────────────────────────────────────────────────────────────────

/**
 * Show download-ready state — card is centred inside the drop zone.
 * @param {HTMLElement} zone
 * @param {string}      filename
 * @param {string}      jobId
 * @param {string}      color
 * @param {Function}    [onReset]  optional callback invoked after zone reset post-save
 * @param {string}      [toolId]   ID of the tool that owns this job. When provided,
 *                                 the download card is suppressed if the user has
 *                                 navigated to a different tool.
 */
export function showDownload(zone, filename, jobId, color, onReset, toolId) {
  const activeTool = getActiveTool();
  if (!activeTool) return;

  // Use caller-supplied toolId first (most reliable), fall back to bgJob lookup.
  const ownerToolId = toolId || getBgJob(jobId)?.tool?.id;
  if (ownerToolId && activeTool.id !== ownerToolId) return;

  const progressWrap = zone?.querySelector('.dz-progress-wrap');
  if (progressWrap?.dataset?.toolId && ownerToolId && progressWrap.dataset.toolId !== ownerToolId) {
    return;
  }

  // The download card is being rendered directly to the user — they can see the
  // result right now. Mark the bg job as already-notified so that navigating away
  // later does NOT fire a second "completed" notification.
  if (jobId) {
    const job = getBgJob(jobId);
    if (job && !job.notified) {
      setBgJob({ ...job, notified: true, pendingNotify: false });
    }
  }

  resetZoneContent(zone);
  zone.classList.add('dz-state-done');

  const ext     = filename.includes('.') ? filename.split('.').pop().toUpperCase() : '';
  const extText = ext ? `${ext} file — ready to save` : 'File ready to save';

  const wrap = document.createElement('div');
  wrap.className = 'dz-download-wrap';
  wrap.innerHTML = `
    <div class="dz-save-card" style="--save-color:${color}">
      <button class="dz-save-close" type="button" title="Close download window" aria-label="Close download window">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      </button>
      <div class="dz-save-icon" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
          <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="1.8"
                stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 20h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="dz-save-info">
        <span class="dz-save-name" title="${escHtml(filename)}">${escHtml(filename)}</span>
        <span class="dz-save-ext">${escHtml(extText)}</span>
      </div>
      <button class="dz-save-btn" type="button">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none"
             style="display:inline;vertical-align:middle;margin-right:5px" aria-hidden="true">
          <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2.2"
                stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 20h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        </svg>Save As…
      </button>
      <div class="dz-save-done">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7"/>
          <path d="M8 12l3 3 5-5" stroke="currentColor" stroke-width="1.9"
                stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Saved successfully
      </div>
    </div>`;

  zone.appendChild(wrap);

  const closeBtn = wrap.querySelector('.dz-save-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      forgetDownloadOwnerFiles(ownerToolId);
      resetZoneContent(zone);
      clearBgJob(jobId, true);
      if (typeof onReset === 'function') onReset();
    });
  }

  // ── ZIP-only: inject "Extract ZIP" button + hint text ──────────────────────
  // Exception: 'archive-protect' produces a password-protected ZIP archive which cannot
  // be unpacked without password. It displays the standard download window instead.
  const isZip = filename.toLowerCase().endsWith('.zip');
  const isArchiveProtect = ownerToolId === 'archive-protect';
  if (isZip && _zipExtractRouter && !isArchiveProtect) {
    const card = wrap.querySelector('.dz-save-card');

    // Extract button — uses the tool's own color (--save-color) via CSS var
    const extractBtn = document.createElement('button');
    extractBtn.className = 'dz-extract-zip-btn';
    extractBtn.type = 'button';
    extractBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none"
         style="display:inline;vertical-align:middle;margin-right:6px" aria-hidden="true">
      <rect x="3" y="13" width="18" height="8" rx="2" stroke="currentColor" stroke-width="1.8" fill="none"/>
      <path d="M12 3v10M8 9l4 4 4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M7 17h2M11 17h2M15 17h2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.55"/>
    </svg>Extract ZIP`;

    // Hint text — small, muted, matches tool color
    const hintEl = document.createElement('p');
    hintEl.className = 'dz-extract-hint';
    hintEl.textContent = 'Click Extract ZIP to unpack your file using the ZIP Extractor';

    // Insert before the dz-save-done div
    const doneDiv = card.querySelector('.dz-save-done');
    card.insertBefore(extractBtn, doneDiv);
    card.insertBefore(hintEl, doneDiv);

    const _EXTRACT_BTN_INNER = extractBtn.innerHTML;

    extractBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const saveBtn = wrap.querySelector('.dz-save-btn');
      extractBtn.disabled = true;
      if (saveBtn) saveBtn.disabled = true;
      extractBtn.textContent = 'Loading…';

      // Remove any previous inline error
      wrap.querySelector('.dz-save-inline-err')?.remove();

      try {
        const res = await fetch(`${BACKEND}/api/download/${jobId}`);
        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const body = await res.json();
            detail = body.detail || body.error || detail;
          } catch (_) { /* not JSON */ }
          throw new Error(detail);
        }

        const blob = await res.blob();
        const file = new File([blob], filename, { type: 'application/zip' });
        const meta = _buildZipExtractMeta(filename, blob);

        // Clean up job and zone before routing
        clearBgJob(jobId, true);
        resetZoneContent(zone);
        if (typeof onReset === 'function') onReset();

        // Route to the ZIP extractor tool
        _zipExtractRouter(file, meta);
      } catch (err) {
        extractBtn.disabled = false;
        if (saveBtn) saveBtn.disabled = false;
        extractBtn.innerHTML = _EXTRACT_BTN_INNER;

        const errEl = document.createElement('div');
        errEl.className = 'dz-save-inline-err';
        errEl.textContent = `Failed to load ZIP: ${err.message}`;
        card.appendChild(errEl);
      }
    });
  }

  const _SAVE_BTN_INNER = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none"
       style="display:inline;vertical-align:middle;margin-right:5px" aria-hidden="true">
    <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2.2"
          stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M5 20h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
  </svg>Save As…`;

  const btn = wrap.querySelector('.dz-save-btn');
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    btn.disabled = true;
    btn.textContent = 'Saving…';

    // Remove any previous inline error so the card looks clean on retry.
    const prevErr = wrap.querySelector('.dz-save-inline-err');
    if (prevErr) prevErr.remove();

    try {
      const res = await fetch(`${BACKEND}/api/download/${jobId}`);
      if (!res.ok) {
        // Read the server's error detail before throwing so we can show it.
        let detail = `HTTP ${res.status}`;
        try {
          const body = await res.json();
          detail = body.detail || body.error || detail;
        } catch (_) { /* body wasn't JSON — use the status code */ }
        throw new Error(detail);
      }

      const blob      = await res.blob();
      const arrayBuf  = await blob.arrayBuffer();
      const uint8     = new Uint8Array(arrayBuf);
      const chunkSize = 8192;
      let binary = '';
      for (let i = 0; i < uint8.length; i += chunkSize) {
        binary += String.fromCharCode(...uint8.subarray(i, i + chunkSize));
      }
      const base64 = btoa(binary);

      // Helper: hide ZIP-only elements on successful save
      const _hideZipExtras = () => {
        wrap.querySelector('.dz-extract-zip-btn')?.remove();
        wrap.querySelector('.dz-extract-hint')?.remove();
      };

      if (window.toolceo && window.toolceo.saveFileAs) {
        const meta = buildConversionMeta({ outputFilename: filename });
        const savedPath = await window.toolceo.saveFileAs(filename, base64, meta);
        if (savedPath) {
          btn.style.display = 'none';
          _hideZipExtras();
          wrap.querySelector('.dz-save-done').classList.add('dz-save-done--visible');
          clearBgJob(jobId, true);
          resetAfterSave(zone, onReset, ownerToolId);
        } else {
          btn.disabled = false;
          btn.innerHTML = _SAVE_BTN_INNER;
        }
      } else {
        const url = URL.createObjectURL(blob);
        const a   = document.createElement('a');
        a.href = url; a.download = filename; a.click();
        URL.revokeObjectURL(url);
        btn.style.display = 'none';
        _hideZipExtras();
        wrap.querySelector('.dz-save-done').classList.add('dz-save-done--visible');
        clearBgJob(jobId, true);
        resetAfterSave(zone, onReset);
      }
    } catch (err) {
      // Restore the button so the user can retry without losing the card.
      btn.disabled = false;
      btn.innerHTML = _SAVE_BTN_INNER;

      // Show the error inline inside the card — don't nuke the whole card.
      const errEl = document.createElement('div');
      errEl.className = 'dz-save-inline-err';
      errEl.textContent = `Save failed: ${err.message}`;
      wrap.querySelector('.dz-save-card').appendChild(errEl);
    }
  });
}

// ─── ERROR ────────────────────────────────────────────────────────────────────

function _formatExecutionErrorDetail(rawMessage) {
  const cleaned = String(rawMessage || '').trim();
  if (!cleaned) {
    return 'An unexpected execution error occurred while processing your file. Please try again.';
  }
  return cleaned;
}

/**
 * Push a standardized execution error notification to the header notification bar.
 * @param {string} rawMessage
 * @param {string} [toolId]
 */
export function notifyToolExecutionError(rawMessage, toolId) {
  const activeTool = getActiveTool();
  const job = toolId ? getBgJobForTool(toolId) : getBgJob();
  const toolLabel = (activeTool && (!toolId || activeTool.id === toolId) ? activeTool.label : null)
    || job?.tool?.label
    || 'Tool';
  const detail = _formatExecutionErrorDetail(rawMessage);
  const authRequired = /youtube rejected|requires browser sign-in|cookie database is currently locked/i.test(detail);

  pushNotification({
    type: 'error',
    message: authRequired ? 'YouTube sign-in required' : `${toolLabel} execution error`,
    detail,
  });
}

/**
 * Handle tool failure: clear any in-card progress/error UI and surface a
 * standardized execution error notification in the header.
 */
export function showError(zone, message, toolId) {
  const activeTool = getActiveTool();
  const matchesActiveTool = !!activeTool && (!toolId || activeTool.id === toolId);

  if (zone && matchesActiveTool) {
    const currentWrap = zone.querySelector('.dz-progress-wrap');
    const wrapMatches = !currentWrap?.dataset?.toolId
      || currentWrap.dataset.toolId === activeTool.id;
    if (wrapMatches) {
      resetZoneContent(zone);
      zone.classList.remove('dz-state-error');
    }
  }

  notifyToolExecutionError(message, toolId);
}

// ─── DOWNLOAD BLOB DIRECT ──────────────────────────────────────────────────────

/**
 * Show download-ready state for direct in-memory blobs (e.g. from /api/pdf/encrypt).
 * @param {HTMLElement} zone
 * @param {Blob}        blob
 * @param {string}      filename
 * @param {string}      color
 * @param {Function}    [onReset]
 * @param {string}      [toolId]   ID of the tool that owns this job. When provided,
 *                                 the download card is suppressed if the user has
 *                                 navigated to a different tool.
 */
export function showDownloadBlobCard(zone, blob, filename, color, onReset, toolId) {
  // Suppress the download card when no tool is active or user is on a different tool
  const activeTool = getActiveTool();
  if (!activeTool) return;
  if (toolId && activeTool.id !== toolId) return;

  const progressWrap = zone?.querySelector('.dz-progress-wrap');
  if (progressWrap?.dataset?.toolId && toolId && progressWrap.dataset.toolId !== toolId) {
    return;
  }

  // Download card is visible to the user right now — suppress any future
  // navigation-triggered "completed" notification for this tool's bg job.
  if (toolId) {
    const job = getBgJobForTool(toolId);
    if (job && !job.notified) {
      setBgJob({ ...job, notified: true, pendingNotify: false });
    }
  }

  resetZoneContent(zone);
  zone.classList.add('dz-state-done');

  const ext     = filename.includes('.') ? filename.split('.').pop().toUpperCase() : '';
  const extText = ext ? `${ext} file — ready to save` : 'File ready to save';

  const wrap = document.createElement('div');
  wrap.className = 'dz-download-wrap';
  wrap.innerHTML = `
    <div class="dz-save-card" style="--save-color:${color}">
      <button class="dz-save-close" type="button" title="Close download window" aria-label="Close download window">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      </button>
      <div class="dz-save-icon" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
          <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="1.8"
                stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 20h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="dz-save-info">
        <span class="dz-save-name" title="${escHtml(filename)}">${escHtml(filename)}</span>
        <span class="dz-save-ext">${escHtml(extText)}</span>
      </div>
      <button class="dz-save-btn" type="button">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none"
             style="display:inline;vertical-align:middle;margin-right:5px" aria-hidden="true">
          <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2.2"
                stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 20h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        </svg>Save As…
      </button>
      <div class="dz-save-done">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7"/>
          <path d="M8 12l3 3 5-5" stroke="currentColor" stroke-width="1.9"
                stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Saved successfully
      </div>
    </div>`;

  zone.appendChild(wrap);

  const closeBtn = wrap.querySelector('.dz-save-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      forgetDownloadOwnerFiles(toolId);
      resetZoneContent(zone);
      clearBgJob();
      if (typeof onReset === 'function') onReset();
    });
  }

  // ── ZIP-only: inject "Extract ZIP" button + hint text ──────────────────────
  const isZip = filename.toLowerCase().endsWith('.zip');
  if (isZip && _zipExtractRouter) {
    const card = wrap.querySelector('.dz-save-card');

    const extractBtn = document.createElement('button');
    extractBtn.className = 'dz-extract-zip-btn';
    extractBtn.type = 'button';
    extractBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none"
         style="display:inline;vertical-align:middle;margin-right:6px" aria-hidden="true">
      <rect x="3" y="13" width="18" height="8" rx="2" stroke="currentColor" stroke-width="1.8" fill="none"/>
      <path d="M12 3v10M8 9l4 4 4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M7 17h2M11 17h2M15 17h2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.55"/>
    </svg>Extract ZIP`;

    const hintEl = document.createElement('p');
    hintEl.className = 'dz-extract-hint';
    hintEl.textContent = 'Click Extract ZIP to unpack your file using the ZIP Extractor';

    const doneDiv = card.querySelector('.dz-save-done');
    card.insertBefore(extractBtn, doneDiv);
    card.insertBefore(hintEl, doneDiv);

    const _EXTRACT_BTN_INNER = extractBtn.innerHTML;

    extractBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const saveBtn = wrap.querySelector('.dz-save-btn');
      extractBtn.disabled = true;
      if (saveBtn) saveBtn.disabled = true;
      extractBtn.textContent = 'Loading…';

      try {
        const file = new File([blob], filename, { type: 'application/zip' });
        const meta = _buildZipExtractMeta(filename, blob);
        const job = toolId ? getBgJobForTool(toolId) : null;
        if (job) clearBgJob(job.jobId, true);
        else clearBgJob();
        resetZoneContent(zone);
        if (typeof onReset === 'function') onReset();
        _zipExtractRouter(file, meta);
      } catch (err) {
        extractBtn.disabled = false;
        if (saveBtn) saveBtn.disabled = false;
        extractBtn.innerHTML = _EXTRACT_BTN_INNER;

        const errEl = document.createElement('div');
        errEl.className = 'dz-save-inline-err';
        errEl.textContent = `Failed to load ZIP: ${err.message}`;
        card.appendChild(errEl);
      }
    });
  }

  const btn = wrap.querySelector('.dz-save-btn');
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    btn.disabled = true;
    btn.textContent = 'Saving…';

    try {
      const arrayBuf  = await blob.arrayBuffer();
      const uint8     = new Uint8Array(arrayBuf);
      const chunkSize = 8192;
      let binary = '';
      for (let i = 0; i < uint8.length; i += chunkSize) {
        binary += String.fromCharCode(...uint8.subarray(i, i + chunkSize));
      }
      const base64 = btoa(binary);

      const _hideZipExtras = () => {
        wrap.querySelector('.dz-extract-zip-btn')?.remove();
        wrap.querySelector('.dz-extract-hint')?.remove();
      };

      if (window.toolceo && window.toolceo.saveFileAs) {
        const meta = buildConversionMeta({ outputFilename: filename });
        const savedPath = await window.toolceo.saveFileAs(filename, base64, meta);
        if (savedPath) {
          btn.style.display = 'none';
          _hideZipExtras();
          wrap.querySelector('.dz-save-done').classList.add('dz-save-done--visible');
          clearBgJob();
          resetAfterSave(zone, onReset, toolId || activeTool?.id);
        } else {
          btn.disabled = false;
          btn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none"
               style="display:inline;vertical-align:middle;margin-right:5px" aria-hidden="true">
            <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2.2"
                  stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M5 20h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
          </svg>Save As…`;
        }
      } else {
        const url = URL.createObjectURL(blob);
        const a   = document.createElement('a');
        a.href = url; a.download = filename; a.click();
        URL.revokeObjectURL(url);
        btn.style.display = 'none';
        _hideZipExtras();
        wrap.querySelector('.dz-save-done').classList.add('dz-save-done--visible');
        clearBgJob();
        resetAfterSave(zone, onReset, toolId || activeTool?.id);
      }
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Save As…';
      showError(zone, `Save failed: ${err.message}`);
    }
  });
}

const _toolbarAddMeta = new WeakMap();

/**
 * Create or update the drop-zone header toolbar (.dz-queue-toolbar) for multi-file queues.
 * Returns the header "+ Add" button so callers can pass it to syncToolbarAddButton().
 */
export function renderQueueToolbar(zone, {
  color,
  countText,
  infoText,
  addId,
  addLabel,
  addTitle,
  clearId,
  clearTitle,
  onAdd,
  onClear,
}) {
  if (!zone) return null;
  zone.querySelector('.dz-queue-toolbar')?.remove();

  const toolbar = document.createElement('div');
  toolbar.className = 'dz-queue-toolbar';
  toolbar.innerHTML = `
    <div class="dz-queue-toolbar-left">
      <span class="dz-queue-count-pill" style="background:${color}; color:#0A1F1C">
        ${escHtml(countText)}
      </span>
      <span class="dz-queue-info-text">${escHtml(infoText)}</span>
    </div>
    <div class="dz-queue-toolbar-actions">
      <button type="button" class="dz-queue-add-btn" id="${escHtml(addId)}"
              title="${escHtml(addTitle || addLabel)}"
              style="color:${color}; border-color:color-mix(in srgb, ${color} 35%, transparent); background:color-mix(in srgb, ${color} 12%, transparent)">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M8 2v12M2 8h12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
        ${escHtml(addLabel)}
      </button>
      <button type="button" class="dz-queue-clear-btn" id="${escHtml(clearId)}" title="${escHtml(clearTitle || 'Clear all')}">
        Clear All
      </button>
    </div>
  `;

  const addBtn = toolbar.querySelector(`#${addId}`);
  const clearBtn = toolbar.querySelector(`#${clearId}`);
  if (addBtn && onAdd) {
    addBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onAdd();
    });
  }
  if (clearBtn && onClear) {
    clearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClear();
    });
  }

  zone.appendChild(toolbar);
  return addBtn;
}

/**
 * Show the header "+ Add" button only once 3 full rows of items are filled.
 * Supports both CSS Grid strips and flex-wrap strips by measuring rendered row count.
 */
export function syncToolbarAddButton(strip, addBtn, itemCount) {
  if (!strip || !addBtn) return;

  const update = () => {
    if (!strip.isConnected || !addBtn.isConnected) return;
    const meta = _toolbarAddMeta.get(strip);
    const count = meta ? meta.count : itemCount;

    let cols = getComputedStyle(strip).gridTemplateColumns
      .split(' ')
      .filter((t) => t && t !== 'none')
      .length;

    if (cols === 0) {
      const children = Array.from(strip.children);
      if (children.length === 0) {
        addBtn.hidden = true;
        addBtn.style.display = 'none';
        return;
      }
      if (strip.clientWidth === 0) {
        addBtn.hidden = true;
        addBtn.style.display = 'none';
        requestAnimationFrame(update);
        return;
      }
      const firstTop = children[0].offsetTop;
      let firstRowCount = 0;
      let hasWrapped = false;
      for (const child of children) {
        if (Math.abs(child.offsetTop - firstTop) <= 2) {
          firstRowCount++;
        } else {
          hasWrapped = true;
          break;
        }
      }
      if (!hasWrapped || firstRowCount === 0) {
        addBtn.hidden = true;
        addBtn.style.display = 'none';
        return;
      }
      cols = firstRowCount;
    }

    const show = count >= cols * 3;
    addBtn.hidden = !show;
    addBtn.style.display = show ? '' : 'none';
  };

  let meta = _toolbarAddMeta.get(strip);
  if (!meta) {
    meta = { count: itemCount, addBtn, ro: null };
    if (typeof ResizeObserver === 'function') {
      meta.ro = new ResizeObserver(update);
      meta.ro.observe(strip);
    }
    _toolbarAddMeta.set(strip, meta);
  } else {
    meta.count = itemCount;
    meta.addBtn = addBtn;
  }

  update();
}
