/**
 * moduleDownload.js
 *
 * Manages the floating module download/install progress panel (#mod-dl-panel).
 * Wires up IPC events from the main process for both download and install phases,
 * and exposes startModuleDownload() and startModuleInstall() for modules.js.
 */

import { pushNotification } from './notificationStore.js';
import { invalidateModuleCache, loadModuleStatuses } from './modulelock.js';
import { makeDraggable, syncFloatingPanelsStack } from './panelDrag.js';

// ─── STATE ────────────────────────────────────────────────────────────────────

let _active = false;        // true while download or install is running
let _paused = false;        // true while paused (connection lost)
let _currentModuleId = null;
let _currentModuleName = null;
let _currentKind = null; // 'module' | 'feature' | 'app-update'
let _currentPhase = 'downloading'; // 'downloading' | 'installing'
let _cancelRequested = false;
let _maxInstallPercent = 0;   // strictly monotonic tracker to prevent installation progress from moving backward
let _dragApi = null;          // { resetPosition, restorePosition } from shared drag utility
let _installFailsafeTimer = null; // prevents installation panel from ever staying stuck on 100%
let _displayInstallPercent = 0;
let _targetInstallPercent = 0;
let _installAnimTimer = null;
let _installCompletedModule = null;
let _isCompleting = false;

const MODULE_NAMES = {
  office: 'Office Module',
  ocr: 'Scan & OCR Module',
  document: 'Document Module',
  ebook: 'eBook Module',
  media: 'Media Module',
};

// ─── PUBLIC API ───────────────────────────────────────────────────────────────

/** Returns true if a download or install is currently active */
export function isDownloadActive() {
  return _active;
}

/**
 * Drive the compact header progress pill (#upd-mini-pill) for mandatory
 * app update downloads, positioned beside #header-search-wrap.
 */
export function showAppUpdateProgress({ version = '', percent = 0, transferred = 0, total = 0, connectionLost = false, phase = 'downloading' } = {}) {
  _active = true;
  _paused = Boolean(connectionLost);
  _currentPhase = phase === 'installing' ? 'installing' : 'downloading';
  _currentKind = 'app-update';
  _currentModuleId = 'app-update';
  _currentModuleName = version ? `ToolCEO v${version}` : 'ToolCEO Update';

  let pill = document.getElementById('upd-mini-pill');
  if (!pill) {
    const searchArea = document.querySelector('.topbar-search-area');
    const searchWrap = document.getElementById('header-search-wrap');
    const host = searchArea || document.body;

    pill = document.createElement('div');
    pill.id = 'upd-mini-pill';
    pill.className = 'upd-mini-pill';
    pill.innerHTML = `
      <div class="upd-mini-left">
        <span class="upd-mini-dot"></span>
        <span class="upd-mini-label"></span>
      </div>
      <div class="upd-mini-track" aria-hidden="true">
        <div class="upd-mini-fill"></div>
      </div>
      <span class="upd-mini-pct">0%</span>
    `;

    if (searchArea && searchWrap) {
      searchArea.insertBefore(pill, searchWrap);
    } else {
      host.appendChild(pill);
    }
  }

  const isInstalling = _currentPhase === 'installing';
  const cleanPercent = isInstalling ? 100 : Math.max(0, Math.min(100, Math.round(percent)));
  const dot = pill.querySelector('.upd-mini-dot');
  const label = pill.querySelector('.upd-mini-label');
  const fill = pill.querySelector('.upd-mini-fill');
  const pct = pill.querySelector('.upd-mini-pct');

  pill.classList.toggle('is-paused', !isInstalling && Boolean(connectionLost));
  if (dot) dot.classList.toggle('is-paused', !isInstalling && Boolean(connectionLost));
  if (label) {
    label.textContent = isInstalling
      ? (version ? `Installing v${version}` : 'Installing')
      : (version ? `v${version}` : 'Updating');
  }
  if (fill) fill.style.transform = `scaleX(${cleanPercent / 100})`;
  if (pct) pct.textContent = `${cleanPercent}%`;

  const sizeInfo = total > 0
    ? `${_fmtMB(transferred)} / ${_fmtMB(total)}`
    : (transferred > 0 ? _fmtMB(transferred) : '');
  pill.title = isInstalling
    ? `Installing ${_currentModuleName}…`
    : (connectionLost
      ? `Waiting for connection — ${_currentModuleName}${sizeInfo ? ` (${sizeInfo})` : ''}`
      : `Updating ${_currentModuleName}${sizeInfo ? ` — ${sizeInfo}` : ''}`);
}

export function hideAppUpdateProgress() {
  _active = false;
  _paused = false;
  _currentKind = null;
  _currentModuleId = null;
  _currentModuleName = null;
  const pill = document.getElementById('upd-mini-pill');
  if (pill) pill.remove();
}

/** Returns the phase: 'downloading' | 'installing' | null */
export function getActivePhase() {
  return _active ? _currentPhase : null;
}

/** Returns the ID of the module currently downloading/installing, or null. */
export function getActiveDownloadModuleId() {
  return _active ? _currentModuleId : null;
}

/** Human label for the active module operation — used by the exit confirmation overlay. */
export function getActiveModuleLabel() {
  if (!_active) return null;
  const id = _currentModuleId;
  const name = _currentModuleName || MODULE_NAMES[id] || (id ? id.replace(/[-_]/g, ' ') : '');
  return {
    id,
    name: name ? name.replace(/^./, (c) => c.toUpperCase()) : 'Module',
    phase: _currentPhase,
  };
}

/** Notify any listening UI components of a module's state change. */
export function notifyModuleState(moduleId, state, percent = null) {
  if (!moduleId) return;
  window.dispatchEvent(new CustomEvent('module-state-changed', { detail: { moduleId, state, percent } }));
}

/** Sync in-memory download state from Electron's active task. */
export function syncActiveDownload(activeDl) {
  if (!activeDl || !activeDl.moduleId) return;
  _active = true;
  _paused = activeDl.paused === true;
  _currentModuleId = activeDl.moduleId;
  _currentPhase = activeDl.phase || 'downloading';

  const panel = document.getElementById('mod-dl-panel');
  const isAlreadyVisible = panel && panel.classList.contains('mod-dl-panel--visible');
  if (!isAlreadyVisible) {
    _showPanel(_currentModuleName, activeDl.total ? _fmtMB(activeDl.total) : '', _currentPhase);
  }

  if (_currentPhase === 'installing') {
    _updateProgress({
      percent: activeDl.percent || 0,
      phase: 'installing',
      message: activeDl.message || 'Installing module files…',
    });
    notifyModuleState(activeDl.moduleId, 'installing', activeDl.percent);
  } else {
    const pct = activeDl.total && activeDl.received
      ? Math.floor((activeDl.received / activeDl.total) * 100)
      : (activeDl.percent || 0);
    _updateProgress({
      percent: pct,
      receivedBytes: activeDl.received,
      totalBytes: activeDl.total,
      phase: 'downloading',
    });
    notifyModuleState(activeDl.moduleId, 'downloading', pct);
  }

  if (_paused) {
    _hideStatusMsg();
    pushNotification({ type: 'warning', message: 'Connection lost — download paused. Waiting for connection…' });
    _showResumeButton();
  }
}

function _notifyBusy() {
  if (_currentKind === 'app-update' || _currentModuleId === 'app-update') {
    pushNotification({
      type: 'warning',
      message: `${_currentModuleName || 'ToolCEO'} is currently updating. Please wait for it to finish.`,
    });
    return;
  }
  if (_currentKind === 'feature') {
    pushNotification({
      type: 'warning',
      message: `${_currentModuleName || 'Phone Transfer'} is currently downloading. Please wait for it to finish.`,
    });
    return;
  }
  pushNotification({ type: 'warning', message: 'A module operation is already in progress.' });
}

/**
 * Step 1: Start download only.
 * mod — a module definition object from the MODULES array (id, name, downloadUrl).
 */
export function startModuleDownload(mod) {
  if (_active) {
    _notifyBusy();
    return;
  }
  if (!window.electronAPI || !window.electronAPI.startModuleDownload) return;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    pushNotification({
      type: 'error',
      message: 'You are currently offline. No internet connection.',
    });
    return;
  }

  _cancelRequested = false;
  _active = true;
  _paused = false;
  _currentPhase = 'downloading';
  _currentKind = 'module';
  _currentModuleId = mod.id;
  _currentModuleName = mod.name || mod.id;

  _showPanel(_currentModuleName, mod.size, 'downloading');
  notifyModuleState(mod.id, 'downloading', 0);

  window.electronAPI.startModuleDownload({ moduleId: mod.id, downloadUrl: mod.downloadUrl })
    .then((result) => {
      if (_cancelRequested) return;
      if (!result || !result.ok) {
        const failedModId = mod.id;
        if (result && result.reason === 'offline') {
          pushNotification({
            type: 'error',
            message: 'You are currently offline. No internet connection.',
          });
          _hidePanel();
          _active = false;
          _paused = false;
          _currentModuleId = null;
          _currentModuleName = null;
          notifyModuleState(failedModId, 'not_downloaded');
        } else if (result && result.reason === 'busy') {
          pushNotification({ type: 'warning', message: 'Another operation is already in progress.' });
        } else if (result && (result.reason === 'connection-lost' || result.paused)) {
          _paused = true;
          _hideStatusMsg();
          pushNotification({ type: 'warning', message: 'Connection lost — download paused. Waiting for connection…' });
          _showResumeButton();
        } else if (result && result.reason !== 'cancelled') {
          pushNotification({
            type: 'error',
            message: `Download failed: ${result?.error || result?.reason || 'Unknown error'}`,
          });
          _hidePanel();
          _active = false;
          _paused = false;
          _currentModuleId = null;
          _currentModuleName = null;
          notifyModuleState(failedModId, 'not_downloaded');
        }
      }
    })
    .catch((err) => {
      if (_cancelRequested) return;
      const failedModId = mod.id;
      pushNotification({
        type: 'error',
        message: `Download error: ${err.message || 'Failed to start download'}`,
      });
      _hidePanel();
      _active = false;
      _paused = false;
      _currentModuleId = null;
      _currentModuleName = null;
      notifyModuleState(failedModId, 'not_downloaded');
    });
}

/**
 * Step 2: Start installation from downloaded zip.
 * mod — a module definition object from the MODULES array (id, name).
 */
export function startModuleInstall(mod) {
  if (_active) {
    _notifyBusy();
    return;
  }
  if (!window.electronAPI || !window.electronAPI.startModuleInstall) return;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    pushNotification({
      type: 'error',
      message: 'You are currently offline. No internet connection.',
    });
    return;
  }

  _cancelRequested = false;
  _active = true;
  _paused = false;
  _currentPhase = 'installing';
  _currentKind = 'module';
  _currentModuleId = mod.id;
  _currentModuleName = mod.name || mod.id;
  _displayInstallPercent = 0;
  _targetInstallPercent = 0;
  _maxInstallPercent = 0;
  _isCompleting = false;
  _stopInstallProgressAnimation();

  _showPanel(_currentModuleName, '', 'installing');
  notifyModuleState(mod.id, 'installing', 0);

  window.electronAPI.startModuleInstall({ moduleId: mod.id })
    .then((result) => {
      if (_cancelRequested) return;
      if (result && result.ok) {
        _handleInstallComplete({ moduleId: mod.id, name: mod.name });
      } else if (!result || !result.ok) {
        const failedModId = mod.id;
        if (result && result.reason === 'busy') {
          pushNotification({ type: 'warning', message: 'Another operation is already in progress.' });
        } else if (result && result.reason !== 'cancelled') {
          pushNotification({
            type: 'error',
            message: `Installation failed: ${result?.error || result?.reason || 'Unknown error'}`,
          });
          _hidePanel();
          _active = false;
          _currentModuleId = null;
          _currentModuleName = null;
          notifyModuleState(failedModId, 'downloaded');
        }
      }
    })
    .catch((err) => {
      if (_cancelRequested) return;
      const failedModId = mod.id;
      pushNotification({
        type: 'error',
        message: `Installation error: ${err.message || 'Failed to extract module archive'}`,
      });
      _hidePanel();
      _active = false;
      _currentModuleId = null;
      _currentModuleName = null;
      notifyModuleState(failedModId, 'downloaded');
    });
}

/**
 * Download an optional feature (e.g. Phone Transfer) using the shared #mod-dl-panel bar.
 */
export async function startFeatureDownload({ id = 'phone-transfer', name = 'Phone Transfer', size = '~18 MB' } = {}) {
  if (_active) {
    _notifyBusy();
    return { ok: false, reason: 'busy' };
  }
  if (!window.electronAPI?.downloadPhoneTransferFeature) {
    return { ok: false, reason: 'unavailable', error: 'Feature download is unavailable.' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    pushNotification({
      type: 'error',
      message: 'You are currently offline. No internet connection.',
    });
    return { ok: false, reason: 'offline', error: 'No internet connection.' };
  }

  _cancelRequested = false;
  _active = true;
  _paused = false;
  _currentPhase = 'downloading';
  _currentKind = 'feature';
  _currentModuleId = id;
  _currentModuleName = name;

  _showPanel(name, size, 'downloading');
  window.dispatchEvent(new CustomEvent('feature-download-state-changed', { detail: { featureId: id, downloading: true } }));

  try {
    const result = await window.electronAPI.downloadPhoneTransferFeature();
    if (_cancelRequested) {
      return { ok: false, reason: 'cancelled' };
    }

    _hidePanel();
    _active = false;
    _paused = false;
    _currentKind = null;
    _currentModuleId = null;
    _currentModuleName = null;

    if (result?.ok) {
      pushNotification({
        type: 'success',
        message: `${name} is downloaded and ready to install.`,
        autoDismiss: true,
      });
    } else if (result?.reason === 'offline') {
      pushNotification({
        type: 'error',
        message: 'You are currently offline. No internet connection.',
      });
    } else if (result?.reason === 'busy') {
      pushNotification({
        type: 'warning',
        message: 'Another download or installation is already in progress.',
      });
    } else if (result?.reason !== 'cancelled') {
      pushNotification({
        type: 'error',
        message: `Download failed: ${result?.error || result?.reason || 'Unknown error'}`,
      });
    }

    window.dispatchEvent(new CustomEvent('feature-download-state-changed', { detail: { featureId: id, downloading: false, result } }));
    return result || { ok: false, reason: 'failed' };
  } catch (err) {
    if (_cancelRequested) return { ok: false, reason: 'cancelled' };
    _hidePanel();
    _active = false;
    _paused = false;
    _currentKind = null;
    _currentModuleId = null;
    _currentModuleName = null;
    const message = err?.message || 'Failed to start download';
    pushNotification({ type: 'error', message: `Download error: ${message}` });
    window.dispatchEvent(new CustomEvent('feature-download-state-changed', { detail: { featureId: id, downloading: false, error: message } }));
    return { ok: false, reason: 'failed', error: message };
  }
}

/**
 * Cancel the active operation (either download or install).
 */
export function cancelActiveOperation(moduleId = null) {
  const targetId = moduleId || _currentModuleId;
  if (!targetId) return;

  _cancelRequested = true;
  if (_dragApi) _dragApi.resetPosition(); // Reset drag position so next panel appears at default location
  if (_currentKind === 'feature') {
    window.electronAPI?.cancelPhoneTransferDownload?.();
    _hidePanel();
    _active = false;
    _paused = false;
    _currentKind = null;
    _currentModuleId = null;
    _currentModuleName = null;
    window.dispatchEvent(new CustomEvent('feature-download-state-changed', { detail: { featureId: targetId, downloading: false, cancelled: true } }));
    pushNotification({ type: 'info', message: 'Download cancelled.', autoDismiss: true });
    return;
  }
  if (_currentPhase === 'installing') {
    if (window.electronAPI && window.electronAPI.cancelModuleInstall) {
      window.electronAPI.cancelModuleInstall();
    }
    _hidePanel();
    _active = false;
    _paused = false;
    _currentModuleId = null;
    _currentModuleName = null;
    notifyModuleState(targetId, 'downloaded');
    pushNotification({ type: 'info', message: 'Installation cancelled. Downloaded files kept for later installation.', autoDismiss: true });
  } else {
    if (window.electronAPI && window.electronAPI.cancelModuleDownload) {
      window.electronAPI.cancelModuleDownload();
    }
    _hidePanel();
    _active = false;
    _paused = false;
    _currentModuleId = null;
    _currentModuleName = null;
    notifyModuleState(targetId, 'not_downloaded');
    pushNotification({ type: 'info', message: 'Download cancelled.', autoDismiss: true });
  }
}

// ─── INSTALL PROGRESS & COMPLETION CONTROLLER ─────────────────────────────────

let _lastRenderedInstallPct = -1;

function _stopInstallProgressAnimation() {
  if (_installAnimTimer) {
    clearInterval(_installAnimTimer);
    _installAnimTimer = null;
  }
}

function _startInstallProgressAnimation() {
  if (_installAnimTimer) return;
  const dlBar = _el('mod-dl-bar-download');
  if (dlBar) dlBar.style.opacity = '0';

  _installAnimTimer = setInterval(() => {
    if (!_active || _currentPhase !== 'installing') {
      _stopInstallProgressAnimation();
      return;
    }

    const instBar = _el('mod-dl-bar-install');
    const pctEl = _el('mod-dl-percent');
    if (!instBar || !pctEl) return;

    if (_displayInstallPercent < _targetInstallPercent) {
      // Smoothly advance toward target with proportional ease
      const diff = _targetInstallPercent - _displayInstallPercent;
      const step = Math.max(0.5, Math.min(4.0, diff * 0.25));
      _displayInstallPercent = Math.min(_targetInstallPercent, _displayInstallPercent + step);
    } else if (_targetInstallPercent > 0 && _targetInstallPercent < 95) {
      // Micro-crawl during quiet periods between backend chunks so progress never looks frozen
      _displayInstallPercent = Math.min(95, _displayInstallPercent + 0.16);
    }

    const rounded = Math.round(_displayInstallPercent);
    if (rounded > _maxInstallPercent) {
      _maxInstallPercent = rounded;
    }
    const clean = _maxInstallPercent;

    if (clean !== _lastRenderedInstallPct) {
      _lastRenderedInstallPct = clean;
      pctEl.textContent = `${clean}%`;
      instBar.style.opacity = '1';
      instBar.style.transform = `scaleX(${clean / 100})`;
    }

    if (clean >= 100) {
      _stopInstallProgressAnimation();
    }
  }, 200);
}

async function _handleInstallComplete(payload = {}) {
  if (_isCompleting) return;
  _isCompleting = true;

  if (_installFailsafeTimer) {
    clearTimeout(_installFailsafeTimer);
    _installFailsafeTimer = null;
  }
  _stopInstallProgressAnimation();

  const completedModuleId = payload?.moduleId || _currentModuleId;
  const completedModuleName = payload?.name || _currentModuleName || (completedModuleId ? (MODULE_NAMES[completedModuleId] || completedModuleId.toUpperCase() + ' Module') : 'Module');

  if (!completedModuleId) {
    _isCompleting = false;
    return;
  }
  if (_installCompletedModule === completedModuleId && !_active) {
    _isCompleting = false;
    return;
  }
  _installCompletedModule = completedModuleId;

  // Finalize UI visually to 100%
  _targetInstallPercent = 100;
  _displayInstallPercent = 100;
  _maxInstallPercent = 100;
  const instBar = _el('mod-dl-bar-install');
  if (instBar) {
    instBar.style.opacity = '1';
    instBar.style.transform = 'scaleX(1)';
  }
  const pctEl = _el('mod-dl-percent');
  if (pctEl) pctEl.textContent = '100%';
  const sizeEl = _el('mod-dl-size');
  if (sizeEl) sizeEl.textContent = 'Installation complete';
  notifyModuleState(completedModuleId, 'installing', 100);

  setTimeout(() => {
    _hidePanel();
    _isCompleting = false;
  }, 500);

  _active = false;
  _paused = false;
  _currentModuleId = null;
  _currentModuleName = null;

  // Invalidate lock cache and refresh
  invalidateModuleCache();
  await loadModuleStatuses();

  pushNotification({
    type: 'success',
    message: `All tools related to the ${completedModuleName} are now unlocked and ready to use.`,
  });

  notifyModuleState(completedModuleId, 'installed');

  // Real-time tool unlock in the dashboard
  document.querySelectorAll(`[data-locked-module="${completedModuleId}"]`).forEach((card) => {
    card.classList.remove('fmt-card--locked');
    card.removeAttribute('data-locked-module');
    const lockIcon = card.querySelector('.fmt-lock-badge, .lock-icon');
    if (lockIcon) lockIcon.remove();
  });
}

// ─── PANEL INIT ───────────────────────────────────────────────────────────────

/**
 * Create the panel DOM, inject into body, and wire up all IPC listeners.
 */
export function initModuleDownloadPanel() {
  if (document.getElementById('mod-dl-panel')) return;

  const panel = document.createElement('div');
  panel.id = 'mod-dl-panel';
  panel.setAttribute('aria-live', 'polite');
  panel.innerHTML = `
    <div class="mod-dl-header">
      <span class="mod-dl-icon" aria-hidden="true">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
          <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2.2"
                stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 20h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        </svg>
      </span>
      <span class="mod-dl-title" id="mod-dl-title">Downloading <strong>…</strong></span>
      <span class="mod-dl-drag-grip" aria-hidden="true">
        <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor">
          <circle cx="2" cy="2" r="1.2"/><circle cx="8" cy="2" r="1.2"/>
          <circle cx="2" cy="6" r="1.2"/><circle cx="8" cy="6" r="1.2"/>
          <circle cx="2" cy="10" r="1.2"/><circle cx="8" cy="10" r="1.2"/>
          <circle cx="2" cy="14" r="1.2"/><circle cx="8" cy="14" r="1.2"/>
        </svg>
      </span>
    </div>
    <div id="mod-dl-status-msg" class="mod-dl-status-msg" style="display:none"></div>
    <div class="mod-dl-bar-row">
      <div class="mod-dl-bar-wrap">
        <div class="mod-dl-bar-fill mod-dl-bar-fill--download" id="mod-dl-bar-download"></div>
        <div class="mod-dl-bar-fill mod-dl-bar-fill--install" id="mod-dl-bar-install"></div>
      </div>
      <span class="mod-dl-percent" id="mod-dl-percent">0%</span>
    </div>
    <div class="mod-dl-footer">
      <span class="mod-dl-size" id="mod-dl-size">0.0 MB</span>
      <div class="mod-dl-actions" id="mod-dl-actions">
        <button class="mod-dl-btn--cancel" id="mod-dl-cancel-btn">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(panel);

  // Cancel button
  panel.querySelector('#mod-dl-cancel-btn').addEventListener('click', () => {
    cancelActiveOperation();
  });

  // ── Draggable window behaviour (header-only handle) ─────────────────────────
  _dragApi = makeDraggable(panel, panel.querySelector('.mod-dl-header'), {
    dragClass: 'mod-dl-panel--dragging',
    resetOnHide: true,
    getOtherPanel: () => document.getElementById('bg-job-bar'),
  });

  if (!window.electronAPI) return;

  // ── Download events ─────────────────────────────────────────────────────────

  // Download progress
  window.electronAPI.onModuleDownloadProgress((payload) => {
    if (_cancelRequested) return; // Ignore events after cancel
    if ((!_active || !_currentModuleId) && payload && payload.moduleId) {
      _active = true;
      _currentPhase = 'downloading';
      _currentModuleId = payload.moduleId;
      _currentModuleName = MODULE_NAMES[payload.moduleId] || (payload.moduleId.toUpperCase() + ' Module');
      _showPanel(_currentModuleName, '', 'downloading');
    }
    _currentPhase = 'downloading';
    _updateProgress(payload);
    notifyModuleState(payload.moduleId, 'downloading', payload.percent);
  });

  // Download complete — cleanly completes download phase and triggers installation
  window.electronAPI.onModuleDownloadComplete(async (payload) => {
    if (_cancelRequested) return; // Ignore if user already cancelled
    const completedModuleId = payload?.moduleId || _currentModuleId;
    const completedModuleName = _currentModuleName || (completedModuleId ? (MODULE_NAMES[completedModuleId] || completedModuleId.toUpperCase() + ' Module') : 'Module');

    // Keep completed download bar full at 100% without retreating backward
    const dlBar = _el('mod-dl-bar-download');
    if (dlBar) {
      dlBar.style.width = '100%';
      dlBar.style.opacity = '1';
    }
    const pctEl = _el('mod-dl-percent');
    if (pctEl) pctEl.textContent = '100%';
    const titleEl = _el('mod-dl-title');
    if (titleEl) titleEl.innerHTML = `Downloaded <strong>${completedModuleName}</strong>`;
    const sizeEl = _el('mod-dl-size');
    if (sizeEl) sizeEl.textContent = 'Download complete. Starting installation…';

    _active = false;
    _paused = false;
    _currentModuleId = null;
    _currentModuleName = null;

    pushNotification({
      type: 'info',
      message: `${completedModuleName} downloaded. Starting installation…`,
      autoDismiss: true,
    });

    setTimeout(() => {
      if (_cancelRequested) return; // Don't auto-start install if cancelled during transition
      startModuleInstall({ id: completedModuleId, name: completedModuleName });
    }, 450);
  });

  // Feature download progress (Phone Transfer)
  if (window.electronAPI.onPhoneTransferDownloadProgress) {
    window.electronAPI.onPhoneTransferDownloadProgress((progress = {}) => {
      if (_cancelRequested || !_active || _currentKind !== 'feature') return;
      _updateProgress({
        percent: progress.percent || 0,
        receivedBytes: progress.received || 0,
        totalBytes: progress.total || 0,
        phase: 'downloading',
      });
    });
  }

  // Download cancelled
  if (window.electronAPI.onModuleDownloadCancelled) {
    window.electronAPI.onModuleDownloadCancelled((payload) => {
      _hidePanel();
      _active = false;
      _paused = false;
      const targetId = payload?.moduleId || _currentModuleId;
      _currentModuleId = null;
      _currentModuleName = null;
      if (targetId) notifyModuleState(targetId, 'not_downloaded');
    });
  }

  // ── Install events ──────────────────────────────────────────────────────────

  // Install progress
  if (window.electronAPI.onModuleInstallProgress) {
    window.electronAPI.onModuleInstallProgress((payload) => {
      if (_cancelRequested) return; // Ignore progress events after cancel
      if ((!_active || !_currentModuleId) && payload && payload.moduleId) {
        _active = true;
        _currentPhase = 'installing';
        _currentModuleId = payload.moduleId;
        _currentModuleName = MODULE_NAMES[payload.moduleId] || (payload.moduleId.toUpperCase() + ' Module');
        _showPanel(_currentModuleName, '', 'installing');
      }
      const wasInstalling = _currentPhase === 'installing';
      _currentPhase = 'installing';
      _updateProgress({
        percent: payload.percent,
        phase: 'installing',
        message: payload.message || 'Installing module files…',
      });
      if (!wasInstalling) {
        notifyModuleState(payload.moduleId, 'installing', payload.percent);
      }
    });
  }

  // Install complete
  if (window.electronAPI.onModuleInstallComplete) {
    window.electronAPI.onModuleInstallComplete(async (payload) => {
      await _handleInstallComplete(payload);
    });
  }

  // Install cancelled
  if (window.electronAPI.onModuleInstallCancelled) {
    window.electronAPI.onModuleInstallCancelled((payload) => {
      _hidePanel();
      _active = false;
      _paused = false;
      const targetId = payload?.moduleId || _currentModuleId;
      _currentModuleId = null;
      _currentModuleName = null;
      if (targetId) notifyModuleState(targetId, 'downloaded');
    });
  }

  // Error listeners
  window.electronAPI.onModuleDownloadError((payload = {}) => {
    const { reason, error } = payload;
    const currentModId = _currentModuleId;

    if (_cancelRequested) return;

    if (reason === 'connection-lost') {
      _paused = true;
      _hideStatusMsg();
      pushNotification({ type: 'warning', message: 'Connection lost — download paused. Waiting for connection…' });
      _showResumeButton();
      const panel = document.getElementById('mod-dl-panel');
      if (panel) panel.classList.add('mod-dl-panel--visible');
    } else if (reason === 'connection-restored') {
      if (window.electronAPI.resumeModuleDownload) {
        window.electronAPI.resumeModuleDownload();
      }
    } else if (reason === 'resuming') {
      _paused = false;
      _hideStatusMsg();
      _showCancelOnly();
      pushNotification({ type: 'info', message: 'Connection restored. Resuming download…', autoDismiss: true });
    } else if (reason === 'offline') {
      pushNotification({ type: 'error', message: 'No internet connection. Please check your network.' });
      _hidePanel();
      _active = false;
      _paused = false;
      _currentModuleId = null;
      _currentModuleName = null;
      notifyModuleState(currentModId, 'not_downloaded');
    } else {
      pushNotification({
        type: 'error',
        message: error || `Module error (${reason || 'unknown'})`,
      });
      _hidePanel();
      _active = false;
      _paused = false;
      _currentModuleId = null;
      _currentModuleName = null;
      notifyModuleState(currentModId, _currentPhase === 'installing' ? 'downloaded' : 'not_downloaded');
    }
  });

  if (window.electronAPI.onModuleInstallError) {
    window.electronAPI.onModuleInstallError((payload = {}) => {
      const { error } = payload;
      const currentModId = _currentModuleId;
      pushNotification({
        type: 'error',
        message: `Installation failed: ${error || 'Failed to extract module archive'}`,
      });
      _hidePanel();
      _active = false;
      _paused = false;
      _currentModuleId = null;
      _currentModuleName = null;
      notifyModuleState(currentModId, 'downloaded');
    });
  }

  // Online / offline
  window.addEventListener('online', () => {
    const titleEl = _el('mod-dl-title');
    if (titleEl && titleEl.dataset.phase === 'app-update') return;
    if (_active && _paused && _currentPhase === 'downloading') {
      if (window.electronAPI && window.electronAPI.resumeModuleDownload) {
        window.electronAPI.resumeModuleDownload();
      }
    }
  });

  window.addEventListener('offline', () => {
    const titleEl = _el('mod-dl-title');
    if (titleEl && titleEl.dataset.phase === 'app-update') return;
    if (_active && !_paused && _currentPhase === 'downloading') {
      _paused = true;
      _hideStatusMsg();
      pushNotification({ type: 'warning', message: 'Connection lost — download paused. Waiting for connection…' });
      _showResumeButton();
    }
  });
}


// ─── PANEL HELPERS ────────────────────────────────────────────────────────────

function _showPanel(moduleName, expectedSize, phase = 'downloading') {
  _currentPhase = phase;
  const panel = document.getElementById('mod-dl-panel');
  if (!panel) return;

  if (_installFailsafeTimer) {
    clearTimeout(_installFailsafeTimer);
    _installFailsafeTimer = null;
  }

  const iconEl = panel.querySelector('.mod-dl-icon');
  const dlBar = _el('mod-dl-bar-download');
  const instBar = _el('mod-dl-bar-install');

  if (phase === 'installing') {
    _maxInstallPercent = 0;
    if (iconEl) {
      iconEl.innerHTML = `
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          <line x1="12" y1="22.08" x2="12" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>`;
    }
    _el('mod-dl-title').innerHTML = `Installing <strong>${moduleName}</strong>`;
    const sizeEl = _el('mod-dl-size');
    if (sizeEl) sizeEl.textContent = 'Installing module files — this may take a few minutes…';

    // The completed download bar smoothly fades out without retreating backward
    if (dlBar) {
      dlBar.style.opacity = '0';
    }
    // The installation bar starts fresh from 0% on the left with no reverse motion
    _lastRenderedInstallPct = -1;
    if (instBar) {
      instBar.style.transition = 'none';
      instBar.style.transform = 'scaleX(0)';
      instBar.style.opacity = '1';
      instBar.offsetHeight; // Force reflow
      instBar.style.transition = '';
    }
  } else {
    _maxInstallPercent = 0;
    if (iconEl) {
      iconEl.innerHTML = `
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
          <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 20h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        </svg>`;
    }
    _el('mod-dl-title').innerHTML = `Downloading <strong>${moduleName}</strong>`;
    const sizeEl = _el('mod-dl-size');
    if (sizeEl) {
      const cleanExpected = expectedSize ? expectedSize.replace('~', '').trim() : '';
      sizeEl.textContent = cleanExpected ? `0.0 MB / ${cleanExpected}` : '0.0 MB';
    }

    _lastRenderedInstallPct = -1;
    if (instBar) {
      instBar.style.transition = 'none';
      instBar.style.transform = 'scaleX(0)';
      instBar.style.opacity = '0';
    }
    if (dlBar) {
      dlBar.style.transition = 'none';
      dlBar.style.transform = 'scaleX(0)';
      dlBar.style.opacity = '1';
      dlBar.offsetHeight;
      dlBar.style.transition = '';
    }
  }

  _el('mod-dl-percent').textContent = '0%';
  _hideStatusMsg();
  _showCancelOnly();
  if (_dragApi) _dragApi.restorePosition();
  panel.classList.add('mod-dl-panel--visible');
  syncFloatingPanelsStack();
}

function _hidePanel() {
  if (_installFailsafeTimer) {
    clearTimeout(_installFailsafeTimer);
    _installFailsafeTimer = null;
  }
  _stopInstallProgressAnimation();
  _displayInstallPercent = 0;
  _targetInstallPercent = 0;
  _maxInstallPercent = 0;
  _isCompleting = false;
  const panel = document.getElementById('mod-dl-panel');
  const cancelBtn = document.getElementById('mod-dl-cancel-btn');
  if (cancelBtn) cancelBtn.style.display = '';
  if (panel) panel.classList.remove('mod-dl-panel--visible');
  syncFloatingPanelsStack();
  _lastRenderedInstallPct = -1;
  const dlBar = _el('mod-dl-bar-download');
  if (dlBar) {
    dlBar.style.transition = 'none';
    dlBar.style.transform = 'scaleX(0)';
    dlBar.style.opacity = '1';
  }
  const instBar = _el('mod-dl-bar-install');
  if (instBar) {
    instBar.style.transition = 'none';
    instBar.style.transform = 'scaleX(0)';
    instBar.style.opacity = '0';
  }
}

function _updateProgress({ percent = 0, receivedBytes = 0, totalBytes = 0, phase = 'downloading', message = '' }) {
  const isExtracting = phase === 'installing' || phase === 'extracting';
  const rawPercent = Math.max(0, Math.min(100, Math.round(percent)));

  if (isExtracting) {
    _targetInstallPercent = Math.max(_targetInstallPercent, rawPercent);

    const titleEl = _el('mod-dl-title');
    if (titleEl && titleEl.dataset.phase !== 'installing') {
      titleEl.dataset.phase = 'installing';
      titleEl.innerHTML = `Installing <strong>${_currentModuleName || 'Module'}</strong>`;
    }
    const sizeEl = _el('mod-dl-size');
    if (sizeEl && message && sizeEl.textContent !== message) {
      sizeEl.textContent = message;
    }

    if (_targetInstallPercent >= 100) {
      _displayInstallPercent = 100;
      _maxInstallPercent = 100;
      _lastRenderedInstallPct = 100;
      _stopInstallProgressAnimation();

      const instBar = _el('mod-dl-bar-install');
      if (instBar) {
        instBar.style.opacity = '1';
        instBar.style.transform = 'scaleX(1)';
      }
      const pctEl = _el('mod-dl-percent');
      if (pctEl) pctEl.textContent = '100%';
      const dlBar = _el('mod-dl-bar-download');
      if (dlBar) dlBar.style.opacity = '0';

      if (!_installFailsafeTimer) {
        _installFailsafeTimer = setTimeout(() => {
          _installFailsafeTimer = null;
          const panel = document.getElementById('mod-dl-panel');
          if (_active || (panel && panel.classList.contains('mod-dl-panel--visible'))) {
            _handleInstallComplete({ moduleId: _currentModuleId, name: _currentModuleName });
          }
        }, 500);
      }
      return;
    }

    _startInstallProgressAnimation();
    return;
  }

  // Downloading phase
  const cleanPercent = rawPercent;
  _el('mod-dl-percent').textContent = `${cleanPercent}%`;

  const dlBar = _el('mod-dl-bar-download');
  if (dlBar) {
    dlBar.style.opacity = '1';
    dlBar.style.transform = `scaleX(${cleanPercent / 100})`;
  }
  const instBar = _el('mod-dl-bar-install');
  if (instBar) {
    instBar.style.opacity = '0';
    instBar.style.transform = 'scaleX(0)';
  }

  const sizeEl = _el('mod-dl-size');
  if (sizeEl) {
    if (totalBytes > 0) {
      sizeEl.textContent = `${_fmtMB(receivedBytes)} / ${_fmtMB(totalBytes)}`;
    } else if (receivedBytes > 0) {
      sizeEl.textContent = _fmtMB(receivedBytes);
    }
  }
}

function _showStatusMsg(msg, isInfo) {
  const el = _el('mod-dl-status-msg');
  if (!el) return;
  el.textContent = msg;
  el.className   = 'mod-dl-status-msg' + (isInfo ? ' mod-dl-status-msg--info' : '');
  el.style.display = '';
}

function _hideStatusMsg() {
  const el = _el('mod-dl-status-msg');
  if (el) el.style.display = 'none';
}

function _showResumeButton() {
  const actions = _el('mod-dl-actions');
  if (!actions) return;
  actions.innerHTML = `
    <span style="display:flex;gap:10px;align-items:center">
      <button class="mod-dl-btn--cancel" id="mod-dl-cancel-btn2">Cancel</button>
      <button class="mod-dl-btn--resume" id="mod-dl-resume-btn">Resume</button>
    </span>`;

  actions.querySelector('#mod-dl-cancel-btn2').addEventListener('click', () => {
    cancelActiveOperation();
  });

  actions.querySelector('#mod-dl-resume-btn').addEventListener('click', () => {
    if (window.electronAPI && window.electronAPI.resumeModuleDownload) {
      Promise.resolve(window.electronAPI.resumeModuleDownload()).then((res) => {
        if (res && !res.ok && res.reason === 'offline') {
          pushNotification({ type: 'warning', message: 'Connection lost — download paused. Waiting for connection…' });
        }
      });
    }
  });
}

function _showCancelOnly() {
  const actions = _el('mod-dl-actions');
  if (!actions) return;
  actions.innerHTML = `
    <button class="mod-dl-btn--cancel" id="mod-dl-cancel-btn">Cancel</button>`;
  actions.querySelector('#mod-dl-cancel-btn').addEventListener('click', () => {
    cancelActiveOperation();
  });
}

// ─── FORMATTING HELPERS ───────────────────────────────────────────────────────

function _el(id) { return document.getElementById(id); }

function _fmtMB(bytes) {
  if (!bytes || isNaN(bytes) || bytes <= 0) return '0.0 MB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}
