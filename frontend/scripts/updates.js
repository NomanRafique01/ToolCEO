/**
 * updates.js
 * Renders the Updates page inside #explore-section.
 */

import { pushNotification } from './notificationStore.js';

let _state = {
  status: 'idle', // 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
  currentVersion: '2.0.2',
  availableVersion: null,
  percent: 0,
  bytesPerSecond: 0,
  error: null,
};
let _updatesInitialized = false;
let _notifiedAvailableVersion = null;
let _notifiedDownloadedVersion = null;

function _readCurrentVersion() {
  try {
    if (window.electronAPI?.appVersion) {
      return window.electronAPI.appVersion;
    }
    if (window.electronAPI?.getAppVersion) {
      return window.electronAPI.getAppVersion() || _state.currentVersion;
    }
  } catch (_) {}
  return _state.currentVersion;
}

function _updatesIcon() {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
    <polyline points="21 3 21 9 15 9"/>
    <path d="M12 16V9M9.5 11.5 12 9l2.5 2.5"/>
  </svg>`;
}

function _shieldUpdateIcon() {
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 2L4 5.5v6.5c0 4.6 3.4 8.6 8 10 4.6-1.4 8-5.4 8-10V5.5L12 2Z"/>
    <path d="M12 15V8M9.5 10.5 12 8l2.5 2.5"/>
  </svg>`;
}

function _circularCheckIcon(spinning = false) {
  const cls = spinning ? 'updates-check-icon updates-spin-circular' : 'updates-check-icon';
  return `<svg class="${cls}" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
    <polyline points="21 3 21 9 15 9"/>
  </svg>`;
}

function _statusMeta(state) {
  switch (state.status) {
    case 'checking':
      return { pillClass: 'updates-status-pill--checking', label: 'Checking' };
    case 'available':
      return { pillClass: 'updates-status-pill--available', label: `v${state.availableVersion} Available` };
    case 'downloading':
      return { pillClass: 'updates-status-pill--downloading', label: 'Downloading' };
    case 'downloaded':
      return { pillClass: 'updates-status-pill--available', label: 'Ready to Install' };
    case 'not-available':
      return { pillClass: 'updates-status-pill--available', label: 'Up to Date' };
    case 'error':
      return { pillClass: 'updates-status-pill--error', label: 'Check Failed' };
    default:
      return { pillClass: '', label: 'Up to Date' };
  }
}

function _formatSpeed(bps) {
  if (!bps || bps <= 0) return '';
  const mb = bps / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

function _renderCards(grid) {
  const { pillClass, label } = _statusMeta(_state);
  const dot = document.getElementById('sidebar-update-dot');
  if (dot) {
    dot.hidden = !(_state.status === 'available' || _state.status === 'downloaded');
  }

  let statusMessage = '';
  if (_state.status === 'available') {
    statusMessage = `ToolCEO v${_state.availableVersion} is available.`;
  } else if (_state.status === 'downloading') {
    statusMessage = `Downloading v${_state.availableVersion || ''}…`;
  } else if (_state.status === 'downloaded') {
    statusMessage = `v${_state.availableVersion || ''} downloaded. Restart to apply update.`;
  } else if (_state.status === 'not-available') {
    statusMessage = `ToolCEO v${_state.currentVersion} is the latest version.`;
  } else if (_state.status === 'error') {
    statusMessage = _state.error || 'Unable to check for updates. Verify your connection and retry.';
  }

  let progressHTML = '';
  if (_state.status === 'downloading') {
    const pct = Math.min(100, Math.max(0, Math.round(_state.percent || 0)));
    const speed = _formatSpeed(_state.bytesPerSecond);
    progressHTML = `
      <div class="updates-progress">
        <div class="updates-progress-meta">
          <span>${pct}%</span>
          <span>${speed}</span>
        </div>
        <div class="updates-progress-track">
          <div class="updates-progress-fill" style="width:${pct}%"></div>
        </div>
      </div>`;
  }

  let actionsHTML = '';
  if (_state.status === 'checking') {
    actionsHTML = `<button class="mod-card-btn mod-card-btn--downloading updates-check-btn" disabled>
      ${_circularCheckIcon(true)}
      Checking…
    </button>`;
  } else if (_state.status === 'available') {
    actionsHTML = `<button class="mod-card-btn mod-card-btn--download" data-update-action="download">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v13m-5-5 5 5 5-5M5 20h14"/></svg>
      Download v${_state.availableVersion}
    </button>`;
  } else if (_state.status === 'downloading') {
    actionsHTML = `<button class="mod-card-btn mod-card-btn--downloading" disabled>
      ${_circularCheckIcon(true)}
      Downloading…
    </button>`;
  } else if (_state.status === 'downloaded') {
    actionsHTML = `<button class="mod-card-btn mod-card-btn--install-now" data-update-action="install">
      ${_circularCheckIcon(false)}
      Install &amp; Restart
    </button>`;
  } else {
    actionsHTML = `<button class="mod-card-btn mod-card-btn--download updates-check-btn" data-update-action="check">
      ${_circularCheckIcon(false)}
      Check for Updates
    </button>`;
  }

  const latestLabel = _state.availableVersion ? `v${_state.availableVersion}` : `v${_state.currentVersion}`;

  grid.innerHTML = `
    <article class="updates-card" style="--mod-color:#C49A6C;--mod-bg:rgba(196,154,108,0.14)" aria-labelledby="updates-status-title">
      <div class="updates-card-top">
        <div class="updates-identity">
          <div class="updates-card-icon">${_shieldUpdateIcon()}</div>
          <div class="updates-identity-text">
            <h2 class="updates-app-name" id="updates-status-title">ToolCEO Desktop</h2>
            <span class="updates-version-line">Installed v${_state.currentVersion}</span>
          </div>
        </div>
        <span class="updates-status-pill ${pillClass}">${label}</span>
      </div>

      <div class="updates-meta-list">
        <div class="updates-meta-row">
          <span class="updates-meta-label">Installed Version</span>
          <span class="updates-meta-value">v${_state.currentVersion}</span>
        </div>
        <div class="updates-meta-row">
          <span class="updates-meta-label">Latest Release</span>
          <span class="updates-meta-value">${latestLabel}</span>
        </div>
        <div class="updates-meta-row">
          <span class="updates-meta-label">Source</span>
          <span class="updates-meta-value">NomanRafique01/ToolCEO</span>
        </div>
      </div>

      ${statusMessage ? `<p class="updates-message">${statusMessage}</p>` : ''}
      ${progressHTML}
      <div class="updates-actions">${actionsHTML}</div>
    </article>`;

  grid.querySelectorAll('[data-update-action]').forEach((btn) => {
    btn.addEventListener('click', () => _handleAction(btn.dataset.updateAction, grid));
  });
}

async function _handleAction(action, grid) {
  // Electron autoUpdater IPC hooks (wired in next step)
  if (action === 'check') {
    if (window.toolceo?.checkForUpdates) {
      _state = { ..._state, status: 'checking', error: null };
      _renderCards(grid);
      await window.toolceo.checkForUpdates();
    } else {
      _state = { ..._state, status: 'checking', error: null };
      _renderCards(grid);
      setTimeout(() => {
        _state = { ..._state, status: 'not-available', error: null };
        const activeGrid = document.getElementById('updates-grid');
        if (activeGrid) _renderCards(activeGrid);
      }, 650);
    }
  } else if (action === 'download' && window.toolceo?.downloadUpdate) {
    _state = { ..._state, status: 'downloading', percent: 0, error: null };
    _renderCards(grid);
    await window.toolceo.downloadUpdate();
  } else if (action === 'install' && window.toolceo?.installUpdate) {
    await window.toolceo.installUpdate();
  }
}

export function setUpdatesUIState(patch) {
  _state = { ..._state, ...patch };
  const dot = document.getElementById('sidebar-update-dot');
  if (dot) {
    dot.hidden = !(_state.status === 'available' || _state.status === 'downloaded');
  }
  const grid = document.getElementById('updates-grid');
  if (grid) _renderCards(grid);
}

function _applyUpdaterEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  setUpdatesUIState(payload);

  if (payload.status === 'available' && payload.availableVersion && _notifiedAvailableVersion !== payload.availableVersion) {
    _notifiedAvailableVersion = payload.availableVersion;
    pushNotification({
      type: 'info',
      message: `ToolCEO v${payload.availableVersion} is available`,
      detail: 'Open the Updates tab to download and install.',
    });
  } else if (payload.status === 'downloaded' && payload.availableVersion && _notifiedDownloadedVersion !== payload.availableVersion) {
    _notifiedDownloadedVersion = payload.availableVersion;
    pushNotification({
      type: 'success',
      message: `ToolCEO v${payload.availableVersion} ready to install`,
      detail: 'Open Updates to restart and apply the update.',
    });
  }
}

export function initUpdates() {
  if (_updatesInitialized) return;
  _updatesInitialized = true;
  _state.currentVersion = _readCurrentVersion();

  if (window.toolceo?.onUpdaterEvent) {
    window.toolceo.onUpdaterEvent(_applyUpdaterEvent);
  }
  if (window.toolceo?.getUpdaterState) {
    window.toolceo.getUpdaterState().then(_applyUpdaterEvent).catch(() => {});
  }
}

export function renderUpdates(container, activateNav) {
  _state.currentVersion = _readCurrentVersion();

  container.innerHTML = `
    <div class="explore-header feature-page-header updates-page-header">
      <button class="fmt-back-btn" id="updates-back-btn" title="Back to Dashboard">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="updates-page-icon">${_updatesIcon()}</div>
      <div class="updates-page-heading">
        <span class="explore-title">Updates</span>
        <span class="updates-page-subtitle">NomanRafique01/ToolCEO • v${_state.currentVersion}</span>
      </div>
    </div>
    <div class="updates-grid" id="updates-grid"></div>
  `;

  document.getElementById('updates-back-btn')?.addEventListener('click', () => activateNav('Dashboard'));

  const grid = document.getElementById('updates-grid');
  if (grid) _renderCards(grid);
}
