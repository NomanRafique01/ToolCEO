/**
 * updates.js
 * Renders the Updates page inside #explore-section.
 */

import { pushNotification } from './notificationStore.js';
import { showAppUpdateProgress, hideAppUpdateProgress } from './moduleDownload.js';

let _state = {
  status: 'idle', // 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'paused' | 'downloaded' | 'aborted' | 'offline-available' | 'offline' | 'error'
  currentVersion: '2.0.3',
  availableVersion: null,
  percent: 0,
  transferred: 0,
  total: 0,
  bytesPerSecond: 0,
  offline: false,
  connectionLost: false,
  error: null,
};
let _updatesInitialized = false;
let _notifiedAvailableVersion = null;
let _notifiedDownloadedVersion = null;
let _notifiedOfflineAvailableVersion = null;
let _hasNotifiedAborted = false;
let _notifiedConnectionLost = false;

function _fmtMB(bytes) {
  const n = Number(bytes) || 0;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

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

function _hasPendingUpdate(status) {
  return status === 'available' || status === 'paused' || status === 'installing' || status === 'installed' || status === 'downloaded' || status === 'aborted' || status === 'offline-available';
}

function _shouldShowUpdateCard(status) {
  return status === 'available' || status === 'downloading' || status === 'paused' || status === 'installing' || status === 'installed' || status === 'downloaded' || status === 'aborted' || status === 'offline-available';
}

function _modSpinnerIcon(size = 12) {
  return `<svg class="mod-spinner" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/>
  </svg>`;
}

function _statusMessageText(state) {
  switch (state.status) {
    case 'available':
      return `ToolCEO v${state.availableVersion} is available.`;
    case 'downloading':
      return state.connectionLost
        ? 'Waiting for internet connection…'
        : `Downloading v${state.availableVersion || ''}…`;
    case 'paused':
      return 'Download paused — waiting for connection to resume…';
    case 'installing':
      return `Installing ToolCEO v${state.availableVersion || ''}…`;
    case 'installed':
      return `ToolCEO v${state.availableVersion || ''} installed. Restart to open the updated version.`;
    case 'downloaded':
      return `v${state.availableVersion || ''} downloaded. Restart to apply update.`;
    case 'aborted':
      return state.error || 'Internet connection lost. Click Update to retry.';
    case 'offline-available':
      return `ToolCEO v${state.availableVersion} is available. Connect to download.`;
    default:
      return `ToolCEO v${state.currentVersion} is up to date.`;
  }
}

function _downloadedBadgeText(state) {
  if (state.status !== 'downloading' && state.status !== 'paused' && state.status !== 'aborted') {
    return '';
  }
  const transferred = Number(state.transferred) || 0;
  if (transferred <= 0) return '';
  const total = Number(state.total) || 0;
  return total > 0 ? `${_fmtMB(transferred)} / ${_fmtMB(total)}` : _fmtMB(transferred);
}

function _renderCards(grid) {
  const dot = document.getElementById('sidebar-update-dot');
  if (dot) {
    dot.hidden = !_hasPendingUpdate(_state.status);
  }

  if (!_shouldShowUpdateCard(_state.status)) {
    grid.classList.add('updates-grid--empty');
    let emptyTitle = 'Up to Date';
    let emptyMessage = `ToolCEO v${_state.currentVersion} is the latest version.`;
    if (_state.status === 'checking') {
      emptyTitle = 'Checking for Updates';
      emptyMessage = 'Looking for the latest release…';
    } else if (_state.status === 'offline') {
      emptyTitle = 'Offline';
      emptyMessage = `You are currently offline. Installed: v${_state.currentVersion}.`;
    }
    grid.innerHTML = `
      <div class="updates-empty-state" role="status">
        <div class="updates-empty-icon" aria-hidden="true">${_shieldUpdateIcon()}</div>
        <h2 class="updates-empty-title">${emptyTitle}</h2>
        <p class="updates-empty-text">${emptyMessage}</p>
      </div>`;
    return;
  }

  grid.classList.remove('updates-grid--empty');

  const statusMessage = _statusMessageText(_state);
  const mbBadgeText = _downloadedBadgeText(_state);

  let actionsHTML = '';
  if (_state.status === 'available' || _state.status === 'aborted' || _state.status === 'offline-available') {
    const btnLabel = _state.availableVersion ? `Update to v${_state.availableVersion}` : 'Update Now';
    actionsHTML = `<button class="mod-card-btn mod-card-btn--download" data-update-action="download">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v13m-5-5 5 5 5-5M5 20h14"/></svg>
      ${btnLabel}
    </button>`;
  } else if (_state.status === 'paused') {
    actionsHTML = `<button class="mod-card-btn mod-card-btn--downloading updates-state-btn--muted" disabled>
      ${_modSpinnerIcon(12)}
      Paused
    </button>`;
  } else if (_state.status === 'downloading') {
    if (_state.connectionLost) {
      actionsHTML = `<button class="mod-card-btn mod-card-btn--downloading updates-state-btn--muted" disabled>
        ${_modSpinnerIcon(12)}
        Waiting…
      </button>`;
    } else {
      actionsHTML = `<button class="mod-card-btn mod-card-btn--downloading" disabled>
        ${_modSpinnerIcon(12)}
        Downloading…
      </button>`;
    }
  } else if (_state.status === 'installing') {
    actionsHTML = `<button class="mod-card-btn mod-card-btn--downloading" disabled>
      ${_modSpinnerIcon(12)}
      Installing…
    </button>`;
  } else if (_state.status === 'installed') {
    actionsHTML = `<button class="mod-card-btn mod-card-btn--install-now" data-update-action="install">
      ${_circularCheckIcon(false)}
      Restart Now
    </button>`;
  } else if (_state.status === 'downloaded') {
    actionsHTML = `<button class="mod-card-btn mod-card-btn--install-now" data-update-action="install">
      ${_circularCheckIcon(false)}
      Install &amp; Restart
    </button>`;
  }

  const latestLabel = _state.availableVersion ? `v${_state.availableVersion}` : `v${_state.currentVersion}`;

  let card = grid.querySelector('.updates-card');
  if (!card) {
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
        </div>

        <div class="updates-meta-list">
          <div class="updates-meta-row">
            <span class="updates-meta-label">Installed Version</span>
            <span class="updates-meta-value">v${_state.currentVersion}</span>
          </div>
          <div class="updates-meta-row">
            <span class="updates-meta-label">Latest Release</span>
            <span class="updates-meta-value" id="updates-latest-release"></span>
          </div>
        </div>

        <div class="updates-status-row">
          <p class="updates-message" id="updates-message"></p>
          <span class="updates-mb-badge" id="updates-mb-badge" hidden></span>
        </div>
        <div class="updates-actions" id="updates-actions"></div>
      </article>`;
    card = grid.querySelector('.updates-card');
  }

  const latestEl = card.querySelector('#updates-latest-release');
  if (latestEl) latestEl.textContent = latestLabel;

  const msgEl = card.querySelector('#updates-message');
  if (msgEl && msgEl.textContent !== statusMessage) {
    msgEl.textContent = statusMessage;
  }

  const mbBadgeEl = card.querySelector('#updates-mb-badge');
  if (mbBadgeEl) {
    mbBadgeEl.textContent = mbBadgeText;
    mbBadgeEl.hidden = !mbBadgeText;
  }

  const actionsEl = card.querySelector('#updates-actions');
  const actionStateKey = `${_state.status}:${_state.connectionLost ? 1 : 0}:${_state.availableVersion || ''}`;
  if (actionsEl && actionsEl.dataset.stateKey !== actionStateKey) {
    actionsEl.dataset.stateKey = actionStateKey;
    actionsEl.innerHTML = actionsHTML;
    actionsEl.querySelectorAll('[data-update-action]').forEach((btn) => {
      btn.addEventListener('click', () => _handleAction(btn.dataset.updateAction, grid));
    });
  }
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
    _state = { ..._state, status: 'downloading', connectionLost: false, error: null };
    _renderCards(grid);
    const res = await window.toolceo.downloadUpdate();
    if (res && !res.ok && res.reason === 'offline') {
      pushNotification({
        type: 'warning',
        message: 'You are currently offline',
        detail: 'Connect to the internet and click Update to download.',
      });
    }
  } else if (action === 'install' && window.toolceo?.installUpdate) {
    await window.toolceo.installUpdate();
  }
}

export function setUpdatesUIState(patch) {
  _state = { ..._state, ...patch };
  const dot = document.getElementById('sidebar-update-dot');
  if (dot) {
    dot.hidden = !_hasPendingUpdate(_state.status);
  }
  const grid = document.getElementById('updates-grid');
  if (grid) _renderCards(grid);
}

function _showMandatoryRestartModal(version, { installed = false } = {}) {
  if (document.getElementById('update-restart-overlay')) return;

  const overlay = document.createElement('div');
  overlay.id = 'update-restart-overlay';
  overlay.className = 'exit-confirm-overlay';
  overlay.setAttribute('role', 'alertdialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'update-restart-title');

  const verLabel = version ? `v${version}` : 'the latest version';
  const badgeText = installed ? 'Update Installed' : 'Update Ready';
  const statusText = installed
    ? `ToolCEO ${verLabel} has been installed. Restart now to open the updated version.`
    : `ToolCEO ${verLabel} has been downloaded. Restart now to install the update and reopen ToolCEO.`;
  const btnLabel = installed ? 'Restart Now' : 'Restart &amp; Update';

  overlay.innerHTML = `
    <div class="exit-confirm-card" style="--ecf-accent: #C49A6C; box-shadow: none;">
      <div class="exit-confirm-header">
        <div class="exit-confirm-badge">
          <span class="exit-confirm-badge-dot" aria-hidden="true"></span>
          <span>${badgeText}</span>
        </div>
        <h2 class="exit-confirm-title" id="update-restart-title">Restart Required to Update</h2>
        <p class="exit-confirm-status">${statusText}</p>
      </div>
      <div class="exit-confirm-actions">
        <button type="button" class="exit-confirm-save" id="update-restart-now-btn">${btnLabel}</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);

  const btn = overlay.querySelector('#update-restart-now-btn');
  if (btn) {
    btn.focus();
    btn.addEventListener('click', () => {
      btn.disabled = true;
      btn.textContent = 'Restarting…';
      window.toolceo?.installUpdate?.();
    });
  }

  // Mandatory restart: block Escape key from dismissing the dialog
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
    }
  });
}

function _applyUpdaterEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  setUpdatesUIState(payload);

  if (payload.status === 'available') {
    _hasNotifiedAborted = false;
    if (payload.availableVersion && _notifiedAvailableVersion !== payload.availableVersion) {
      _notifiedAvailableVersion = payload.availableVersion;
      pushNotification({
        type: 'info',
        message: `ToolCEO v${payload.availableVersion} is available`,
        detail: 'Downloading update automatically…',
      });
    }
    showAppUpdateProgress({
      version: payload.availableVersion || '',
      percent: payload.percent || 0,
      transferred: payload.transferred || 0,
      total: payload.total || 0,
      connectionLost: false,
    });
  } else if (payload.status === 'downloading') {
    _hasNotifiedAborted = false;
    if (payload.connectionLost) {
      if (!_notifiedConnectionLost) {
        _notifiedConnectionLost = true;
        pushNotification({
          type: 'warning',
          message: 'Waiting for internet connection',
          detail: `ToolCEO v${payload.availableVersion || ''} download is waiting for connection…`,
        });
      }
    } else {
      _notifiedConnectionLost = false;
    }
    showAppUpdateProgress({
      version: payload.availableVersion || '',
      percent: payload.percent || 0,
      transferred: payload.transferred || 0,
      total: payload.total || 0,
      connectionLost: Boolean(payload.connectionLost),
    });
  } else if (payload.status === 'paused') {
    hideAppUpdateProgress();
    if (!_notifiedConnectionLost) {
      _notifiedConnectionLost = true;
      pushNotification({
        type: 'warning',
        message: 'Waiting for internet connection',
        detail: `ToolCEO v${payload.availableVersion || ''} paused at ${_fmtMB(payload.transferred)}. Will resume automatically when online.`,
      });
    }
  } else if (payload.status === 'installing') {
    _notifiedConnectionLost = false;
    hideAppUpdateProgress();
  } else if (payload.status === 'installed') {
    _notifiedConnectionLost = false;
    hideAppUpdateProgress();
    if (payload.availableVersion && _notifiedDownloadedVersion !== payload.availableVersion) {
      _notifiedDownloadedVersion = payload.availableVersion;
      pushNotification({
        type: 'success',
        message: `ToolCEO v${payload.availableVersion} installed`,
        detail: 'Restart ToolCEO to launch the updated version.',
      });
    }
    _showMandatoryRestartModal(payload.availableVersion, { installed: true });
  } else if (payload.status === 'downloaded') {
    _notifiedConnectionLost = false;
    hideAppUpdateProgress();
    if (payload.availableVersion && _notifiedDownloadedVersion !== payload.availableVersion) {
      _notifiedDownloadedVersion = payload.availableVersion;
      pushNotification({
        type: 'success',
        message: `ToolCEO v${payload.availableVersion} ready to install`,
        detail: 'Restart required to apply the update.',
      });
    }
    _showMandatoryRestartModal(payload.availableVersion, { installed: false });
  } else if (payload.status === 'aborted') {
    hideAppUpdateProgress();
    if (!_hasNotifiedAborted) {
      _hasNotifiedAborted = true;
      pushNotification({
        type: 'warning',
        message: 'Update download stopped',
        detail: 'Internet connection lost. Open Updates to retry when online.',
      });
    }
  } else if (payload.status === 'offline-available') {
    hideAppUpdateProgress();
    if (payload.availableVersion && _notifiedOfflineAvailableVersion !== payload.availableVersion) {
      _notifiedOfflineAvailableVersion = payload.availableVersion;
      pushNotification({
        type: 'warning',
        message: `ToolCEO v${payload.availableVersion} is available`,
        detail: 'You are offline. Connect to the internet and update from Updates.',
      });
    }
  } else if (payload.status === 'offline' || payload.status === 'error') {
    hideAppUpdateProgress();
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
        <span class="updates-page-subtitle">ToolCEO Desktop • v${_state.currentVersion}</span>
      </div>
    </div>
    <div class="updates-grid" id="updates-grid"></div>
  `;

  document.getElementById('updates-back-btn')?.addEventListener('click', () => activateNav('Dashboard'));

  const grid = document.getElementById('updates-grid');
  if (grid) _renderCards(grid);
}
