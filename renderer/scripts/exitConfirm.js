/**
 * exitConfirm.js
 *
 * Exit-confirmation overlay shown whenever the user tries to close ToolCEO
 * while work is in progress, an executed tool output is ready to save,
 * files are loaded, or a module is downloading / installing.
 */

import {
  getActiveTool,
  getRunningBgJobs,
  getSaveableBgJobs,
  saveBgJobByKey,
} from './toolstate.js';
import { hasAnyToolFiles, getLoadedToolFileCount } from './fileState.js';
import { getActiveModuleLabel, isDownloadActive } from './moduleDownload.js';

// ─── CONSTANTS ─────────────────────────────────────────────────────────────────

const DEFAULT_ACCENT = '#00C4A7';

const MODULE_COLORS = {
  office:           '#60A5FA',
  ocr:              '#F472B6',
  document:         '#34D399',
  ebook:            '#FBBF24',
  media:            '#FB923C',
  'phone-transfer': '#38BDF8',
};

// ─── STATE ─────────────────────────────────────────────────────────────────────

let _overlay = null;
let _lastFocus = null;

// ─── HELPERS ───────────────────────────────────────────────────────────────────

function _esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _plural(n, one, many) { return n === 1 ? one : many; }

/** True if the drop zone is mid-scan or mid-process (spinner / progress bar visible). */
function _isDropZoneProcessing() {
  const zone = document.getElementById('drop-zone');
  if (!zone) return false;
  return zone.classList.contains('dz-state-processing')
    || zone.classList.contains('dz-state-scanning')
    || !!zone.querySelector('.dz-progress-wrap');
}

/** True if any file thumbnail / queue strip is visible in the active drop zone. */
function _dropZoneHasLoadedFiles() {
  const zone = document.getElementById('drop-zone');
  if (!zone) return false;
  return !!zone.querySelector(
    '.dz-queue-toolbar, .dz-merge-thumb-strip, .dz-merge-arc-strip,' +
    '.dz-pdf-thumb-wrap, .dz-compress-thumb-wrap, .dz-encrypt-thumb-wrap,' +
    '.dz-ebook-thumb-wrap, .dz-audio-compress-thumb-wrap, .dz-docx-thumb-wrap, .dz-pptx-thumb-wrap,' +
    '.dz-xlsx-thumb-wrap, .dz-txt-thumb-wrap, .dz-odt-thumb-wrap, .dz-csv-thumb-wrap,' +
    '.dz-img-preview-wrap, .dz-jpg-thumb-strip, .dz-png-thumb-strip,' +
    '.dz-webp-thumb-strip, .dz-svg-thumb-strip, .dz-archive-thumb-strip,' +
    '.dz-extract-thumb-wrap, .dz-arc-conv-thumb-wrap, .dz-inspect-thumb-wrap,' +
    '.dz-split-thumb-wrap, .dz-arc-protect-thumb-wrap, .dz-arc-duplicate-thumb-wrap,' +
    '.dz-imgcmp-thumb-strip, .dz-imgpdf-thumb-strip, .dz-pdf-word-thumb-wrap,' +
    '.dz-pdf-excel-thumb-wrap, .dz-pdf-html-thumb-wrap, .dz-pdf-txt-thumb-wrap'
  );
}

/** Returns the visible foreground Save button if an executed tool output is ready. */
function _getForegroundSaveBtn() {
  const btn = document.querySelector('#drop-zone .dl-save-btn, .dl-panel .dl-save-btn');
  if (!btn || btn.disabled) return null;
  const style = window.getComputedStyle(btn);
  if (style.display === 'none' || style.visibility === 'hidden') return null;
  return btn;
}

/** Files held by the active tool's in-memory slot (fallback if global count is 0). */
function _activeToolFileCount() {
  const tool = getActiveTool();
  if (!tool || !tool.id) return 0;
  const state = window.toolceoFileState?.get?.(tool.id);
  return state && Array.isArray(state.files) ? state.files.length : 0;
}

/** True if anything warrants showing the overlay. */
function _isBusy() {
  return !!(
    isDownloadActive()
    || getRunningBgJobs().length
    || getSaveableBgJobs().length
    || _getForegroundSaveBtn()
    || _isDropZoneProcessing()
    || hasAnyToolFiles()
    || _dropZoneHasLoadedFiles()
  );
}

// ─── COPY & THEME BUILDER ──────────────────────────────────────────────────────

/**
 * Returns { accentColor, badge, title, status, quitLabel, canSave } for the current state.
 * Severity priority:
 *   module install → module download → running jobs → executed output ready to save → files loaded.
 */
function _buildCopy() {
  const moduleOp     = getActiveModuleLabel();
  const runningJobs  = getRunningBgJobs();
  const saveableJobs = getSaveableBgJobs();
  const fgSaveBtn    = _getForegroundSaveBtn();
  const domBusy      = _isDropZoneProcessing();
  const activeTool   = getActiveTool();
  const fileCount    = Math.max(getLoadedToolFileCount(), _activeToolFileCount());
  const filesVisible = hasAnyToolFiles() || _dropZoneHasLoadedFiles();
  const hasSaveable  = saveableJobs.length > 0 || !!fgSaveBtn;

  let accentColor = DEFAULT_ACCENT;
  let badge       = 'Confirm';
  let title;
  let status;
  let quitLabel   = 'Quit Anyway';
  let canSave     = false;

  const isFeature   = moduleOp?.id === 'phone-transfer';
  const isAppUpdate = moduleOp?.id === 'app-update';

  /* ── Module / feature installing ───────────────────────────────────────── */
  if (moduleOp && moduleOp.phase === 'installing') {
    accentColor = MODULE_COLORS[moduleOp.id] || DEFAULT_ACCENT;
    badge       = 'Installing';
    title       = isFeature ? `${moduleOp.name} feature installing` : 'Module installation in progress';
    status      = `Closing now may leave ${moduleOp.name} partially installed and require a reinstall.`;

  /* ── App update / module / feature downloading ─────────────────────────── */
  } else if (moduleOp) {
    accentColor = isAppUpdate ? '#C49A6C' : (MODULE_COLORS[moduleOp.id] || DEFAULT_ACCENT);
    badge       = isAppUpdate ? 'Updating' : 'Downloading';
    title       = isAppUpdate
      ? 'App update in progress'
      : (isFeature ? `${moduleOp.name} feature downloading` : 'Module download in progress');
    status      = isAppUpdate
      ? `Closing now will cancel the ${moduleOp.name} update and discard progress.`
      : `Closing now will cancel the ${moduleOp.name} download and discard progress.`;

  /* ── Multiple active conversions ────────────────────────────────────────── */
  } else if (runningJobs.length > 1) {
    const firstTool = runningJobs[0]?.tool;
    accentColor = firstTool?.color || activeTool?.color || DEFAULT_ACCENT;
    badge       = `${runningJobs.length} Running`;
    title       = `${runningJobs.length} conversions in progress`;
    status      = 'Quitting now will stop all active tasks and discard incomplete output.';
    canSave     = hasSaveable;

  /* ── Single active conversion ───────────────────────────────────────────── */
  } else if (runningJobs.length === 1 || domBusy) {
    const jobTool = runningJobs[0]?.tool;
    accentColor = jobTool?.color || activeTool?.color || DEFAULT_ACCENT;
    badge       = 'Processing';
    title       = 'Conversion in progress';
    status      = 'Quitting now will stop the current operation and discard incomplete output.';
    canSave     = hasSaveable;

  /* ── Executed tool output ready to save ─────────────────────────────────── */
  } else if (hasSaveable) {
    const savedTool = saveableJobs[0]?.tool;
    const count     = saveableJobs.length || 1;
    accentColor = savedTool?.color || activeTool?.color || DEFAULT_ACCENT;
    badge       = 'Ready to Save';
    title       = 'Save your output before quitting?';
    status      = count > 1
      ? `${count} completed outputs have not been saved yet.`
      : 'Your converted output has not been saved yet.';
    canSave     = true;

  /* ── Files loaded, nothing running ─────────────────────────────────────── */
  } else if (filesVisible) {
    accentColor = activeTool?.color || DEFAULT_ACCENT;
    badge       = 'Unsaved';
    title       = 'Clear loaded workspace?';
    status      = fileCount > 0
      ? `${fileCount} loaded ${_plural(fileCount, 'file', 'files')} and any unsaved results will be cleared on exit.`
      : 'Loaded files and any unsaved results will be cleared on exit.';

  /* ── Fallback ───────────────────────────────────────────────────────────── */
  } else {
    accentColor = activeTool?.color || DEFAULT_ACCENT;
    badge       = 'Confirm';
    title       = 'Quit ToolCEO?';
    status      = 'Are you sure you want to close the application?';
    quitLabel   = 'Quit';
  }

  return { accentColor, badge, title, status, quitLabel, canSave };
}

// ─── SAVE HANDLER ──────────────────────────────────────────────────────────────

async function _triggerSaveOutputs() {
  const saveableJobs = getSaveableBgJobs();
  if (saveableJobs.length > 0) {
    for (const job of saveableJobs) {
      const key = String(job.clientId || job.jobId || '');
      if (key) {
        await saveBgJobByKey(key);
      }
    }
    return;
  }

  const fgSaveBtn = _getForegroundSaveBtn();
  if (fgSaveBtn) {
    fgSaveBtn.click();
  }
}

// ─── OVERLAY ───────────────────────────────────────────────────────────────────

function _buildOverlay({ accentColor, badge, title, status, quitLabel, canSave }) {
  const overlay = document.createElement('div');
  overlay.id    = 'exit-confirm-overlay';
  overlay.className = 'exit-confirm-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'exit-confirm-title');

  const saveBtnHtml = canSave
    ? `<button type="button" class="exit-confirm-save" id="exit-confirm-save">Save Output</button>`
    : '';

  overlay.innerHTML = `
    <div class="exit-confirm-card" style="--ecf-accent: ${_esc(accentColor)}">
      <div class="exit-confirm-header">
        <div class="exit-confirm-badge">
          <span class="exit-confirm-badge-dot" aria-hidden="true"></span>
          <span>${_esc(badge)}</span>
        </div>
        <h2 class="exit-confirm-title" id="exit-confirm-title">${_esc(title)}</h2>
        <p class="exit-confirm-status">${_esc(status)}</p>
      </div>
      <div class="exit-confirm-actions">
        <button type="button" class="exit-confirm-cancel" id="exit-confirm-cancel">Cancel</button>
        ${saveBtnHtml}
        <button type="button" class="exit-confirm-quit"   id="exit-confirm-quit">${_esc(quitLabel)}</button>
      </div>
    </div>`;

  return overlay;
}

function _showOverlay() {
  if (_overlay) return;

  _lastFocus = document.activeElement;
  const copy = _buildCopy();

  _overlay = _buildOverlay(copy);
  document.body.appendChild(_overlay);
  document.body.classList.add('exit-confirm-active');

  /* Quit */
  _overlay.querySelector('#exit-confirm-quit').addEventListener('click', () => {
    _hideOverlay();
    _confirmQuit();
  });

  /* Save Output — closes overlay and opens the Save As directory dialog */
  const saveBtn = _overlay.querySelector('#exit-confirm-save');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      _hideOverlay();
      _triggerSaveOutputs().catch(() => {});
    });
  }

  /* Cancel — backdrop click also cancels */
  const cancel = () => _hideOverlay();
  _overlay.querySelector('#exit-confirm-cancel').addEventListener('click', cancel);
  _overlay.addEventListener('mousedown', (e) => { if (e.target === _overlay) cancel(); });

  /* Focus Cancel by default without triggering a neon focus ring */
  _overlay.querySelector('#exit-confirm-cancel').focus();

  /* Keyboard */
  _overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); cancel(); return; }
    if (e.key !== 'Tab') return;
    const focusables = _overlay.querySelectorAll('button, input, [tabindex]');
    if (!focusables.length) return;
    const first = focusables[0];
    const last  = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  });
}

function _hideOverlay() {
  if (!_overlay) return;
  const el = _overlay;
  _overlay = null;
  el.classList.add('exit-confirm-leaving');
  setTimeout(() => {
    el.remove();
    document.body.classList.remove('exit-confirm-active');
  }, 200);
  if (_lastFocus && typeof _lastFocus.focus === 'function') {
    try { _lastFocus.focus(); } catch (_) {}
  }
}

function _confirmQuit() {
  window.toolceo?.confirmQuitApp?.().catch?.(() => {});
}

// ─── REQUEST HANDLER ───────────────────────────────────────────────────────────

function _handleRequest(payload = {}) {
  if (!_isBusy()) {
    _confirmQuit();
    return;
  }
  if (payload && payload.minimized && window.toolceo?.showMinimizedExitConfirm) {
    window.toolceo.showMinimizedExitConfirm(_buildCopy()).catch(() => _showOverlay());
    return;
  }
  _showOverlay();
}

// ─── INIT ──────────────────────────────────────────────────────────────────────

export function initExitConfirm() {
  if (window.toolceo?.onExitConfirmRequest) {
    window.toolceo.onExitConfirmRequest(_handleRequest);
  }
  if (window.toolceo?.onExitConfirmSave) {
    window.toolceo.onExitConfirmSave(() => {
      _triggerSaveOutputs().catch(() => {});
    });
  }
}
