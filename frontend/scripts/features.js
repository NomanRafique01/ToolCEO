/** Optional, separately downloadable ToolCEO features. */

import { pushNotification } from './notificationStore.js';
import { showConfirmModal } from '../tools/shared/confirmModal.js';
import {
  startFeatureDownload,
  cancelActiveOperation,
  isDownloadActive,
  getActiveDownloadModuleId,
} from './moduleDownload.js';

const PHONE_ACCENT = '#38BDF8';
let _progress = { received: 0, total: 0, percent: 0 };
let _downloadingRequested = false;
let _installing = false;
let _uninstalling = false;
let _unsubscribeProgress = null;

function _featuresIcon() {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M11 3.5 13.1 9.1 18.7 11.2 13.1 13.3 11 18.9 8.9 13.3 3.3 11.2 8.9 9.1 11 3.5Z"/>
    <path d="M19 3.5v3M17.5 5h3M18.5 17v2.5M17.25 18.25h2.5"/>
  </svg>`;
}

function _phoneIcon() {
  return `<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="6.2" y="2.1" width="11.6" height="19.8" rx="2.8" />
    <path d="M10 5.4h4M11 18.6h2" />
    <path d="M2.8 8.3a7 7 0 0 0 0 7.4M21.2 8.3a7 7 0 0 1 0 7.4" />
    <path d="M4.9 10.4a3.1 3.1 0 0 0 0 3.2M19.1 10.4a3.1 3.1 0 0 1 0 3.2" opacity=".72" />
  </svg>`;
}

function _renderCard(grid, status) {
  const downloading = Boolean(
    status.downloading
    || _downloadingRequested
    || (isDownloadActive() && getActiveDownloadModuleId() === 'phone-transfer')
  );
  let buttons = '';

  if (_installing || _uninstalling) {
    buttons = `<button class="mod-card-btn mod-card-btn--installing" disabled>
      <svg class="mod-spinner" width="12" height="12" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/></svg>
      ${_installing ? 'Waiting for Windows approval…' : 'Removing feature…'}
    </button>`;
  } else if (downloading) {
    buttons = `<button class="mod-card-btn mod-card-btn--downloading" disabled>
      <svg class="mod-spinner" width="12" height="12" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/></svg>
      <span class="feature-dl-label">Downloading…</span>
    </button><button class="mod-card-btn mod-card-btn--cancel" data-feature-action="cancel">Cancel</button>`;
  } else if (status.installed) {
    buttons = `<button class="mod-card-btn mod-card-btn--installed" disabled>
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M3 8l4 4 6-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      Installed
    </button><button class="mod-card-btn mod-card-btn--cancel feature-remove-btn" data-feature-action="uninstall">Uninstall</button>`;
  } else if (status.downloaded) {
    buttons = `<button class="mod-card-btn mod-card-btn--install-now" data-feature-action="install">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M5 20h14"/></svg>
      Install Feature
    </button>`;
  } else {
    buttons = `<button class="mod-card-btn mod-card-btn--download" data-feature-action="download">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v13m-5-5 5 5 5-5M5 20h14"/></svg>
      Download Feature
    </button>`;
  }

  grid.innerHTML = `
    <article class="mod-card phone-feature-card" style="--mod-color:${PHONE_ACCENT};--mod-bg:rgba(56,189,248,.13)" aria-labelledby="phone-feature-title">
      <div class="phone-feature-topline">
        <div class="mod-card-icon phone-feature-icon">${_phoneIcon()}</div>
      </div>
      <h2 class="mod-card-name" id="phone-feature-title">Phone Transfer</h2>
      <div class="mod-card-size">~18 MB</div>
      <p class="phone-feature-description">Send photos and files from your phone directly into the ToolCEO tool you’re using.</p>
      <ul class="mod-card-unlocks phone-feature-details">
        <li>Pair with a QR code on the same local network</li>
        <li>Upload directly to the active ToolCEO tool</li>
        <li>Firewall access stays limited to your local network</li>
      </ul>
      <div class="phone-feature-approval">
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5 2.5 3.7v4.1c0 3.1 2.3 5.5 5.5 6.7 3.2-1.2 5.5-3.6 5.5-6.7V3.7L8 1.5Z" stroke="currentColor" stroke-width="1.25"/><path d="M5.5 8 7.2 9.7l3.5-3.6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span>Administrator approval is requested only when you install the feature.</span>
      </div>
      <div class="mod-card-actions phone-feature-actions">${buttons}</div>
    </article>`;

  const actionButtons = grid.querySelectorAll('[data-feature-action]');
  actionButtons.forEach((button) => {
    button.addEventListener('click', () => _handleAction(button.dataset.featureAction, grid));
  });
}

async function _readStatus() {
  try {
    return await window.electronAPI.getPhoneTransferFeatureStatus();
  } catch (error) {
    pushNotification({
      type: 'warning',
      message: 'Could not check Phone Transfer status.',
      detail: error?.message || 'Please try reopening the Features page.',
    });
    return { featureVersion: '2.0.2', installed: false, downloaded: false, downloading: false };
  }
}

async function _refresh(grid) {
  const status = await _readStatus();
  if (status.progress) _progress = status.progress;
  _renderCard(grid, status);
}

async function _handleAction(action, grid) {
  const api = window.electronAPI;
  if (!api) return;

  if (action === 'download') {
    _progress = { received: 0, total: 0, percent: 0 };
    _downloadingRequested = true;
    _renderCard(grid, { installed: false, downloaded: false, downloading: true });
    const started = await startFeatureDownload({ id: 'phone-transfer', name: 'Phone Transfer', size: '~18 MB' });
    _downloadingRequested = false;
    if (!started?.ok && started?.reason !== 'cancelled' && started?.reason !== 'busy') {
      pushNotification({
        type: 'warning',
        message: 'Phone Transfer download could not start.',
        detail: started?.error || 'Check your internet connection and try again.',
      });
    }
    await _refresh(grid);
    return;
  }

  if (action === 'cancel') {
    cancelActiveOperation('phone-transfer');
    await api.cancelPhoneTransferDownload?.();
    return;
  }

  if (action === 'install') {
    const approved = await showConfirmModal({
      title: 'Set Up Phone Transfer',
      message: 'Allow your phone to connect to ToolCEO over your local Wi-Fi.',
      detail: 'Windows will ask for permission once to enable a private local connection. Only devices on your own Wi-Fi network can connect.',
      confirmLabel: 'Allow & Install',
      cancelLabel: 'Not now',
      accentColor: PHONE_ACCENT,
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 1.5 2.5 3.7v4.1c0 3.1 2.3 5.5 5.5 6.7 3.2-1.2 5.5-3.6 5.5-6.7V3.7L8 1.5Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>
        <path d="M5.5 8 7.2 9.7l3.5-3.6" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`,
    });
    if (!approved) return;
    _installing = true;
    await _refresh(grid);
    let result;
    try {
      result = await api.installPhoneTransferFeature();
    } catch (error) {
      result = { ok: false, error: error.message || 'Phone Transfer installation failed.' };
    } finally {
      _installing = false;
    }
    if (!result?.ok) {
      pushNotification({
        type: 'warning',
        message: 'Phone Transfer setup did not finish.',
        detail: result?.error || 'Windows permission is required to enable local Wi-Fi transfers. Click Install Feature to try again.',
      });
    } else {
      pushNotification({ type: 'success', message: 'Phone Transfer is installed and ready to use.' });
    }
    await _refresh(grid);
    return;
  }

  if (action === 'uninstall') {
    const approved = await showConfirmModal({
      title: 'Uninstall Phone Transfer',
      message: 'Remove the feature and its Windows Firewall rules?',
      detail: 'ToolCEO will ask for administrator approval to remove the rules. Your downloaded package will remain available for reinstalling.',
      confirmLabel: 'Remove feature',
      cancelLabel: 'Keep feature',
      accentColor: '#FB7185',
    });
    if (!approved) return;
    _uninstalling = true;
    await _refresh(grid);
    const result = await api.uninstallPhoneTransferFeature();
    _uninstalling = false;
    if (!result?.ok) {
      pushNotification({
        type: 'warning',
        message: 'Phone Transfer could not be uninstalled.',
        detail: result?.error || 'Windows permission was not granted to finish removing Phone Transfer.',
      });
    } else {
      pushNotification({ type: 'success', message: 'Phone Transfer was uninstalled.' });
    }
    await _refresh(grid);
  }
}

export async function renderFeatures(container, activateNav) {
  if (_unsubscribeProgress) _unsubscribeProgress();
  _progress = { received: 0, total: 0, percent: 0 };
  container.innerHTML = `
    <div class="explore-header feature-page-header">
      <button class="fmt-back-btn" title="Back to Dashboard" aria-label="Back to Dashboard">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M10 3 5 8l5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <div class="fmt-category-icon phone-feature-page-icon" aria-hidden="true">${_featuresIcon()}</div>
      <div class="feature-page-heading"><span class="explore-title">Features</span><span class="feature-page-subtitle">Optional tools you can add when you need them</span></div>
    </div>
    <div class="feature-grid mod-grid" id="optional-feature-grid"><div class="mod-loading">Loading features…</div></div>`;
  container.querySelector('.fmt-back-btn').addEventListener('click', () => activateNav('Dashboard'));

  const grid = container.querySelector('#optional-feature-grid');
  const status = await _readStatus();
  if (status.progress) _progress = status.progress;
  _renderCard(grid, status);
  const onFeatureDownloadState = (e) => {
    if (e?.detail?.featureId && e.detail.featureId !== 'phone-transfer') return;
    if (!e?.detail?.downloading) {
      _downloadingRequested = false;
      _progress = { received: 0, total: 0, percent: 0 };
    }
    if (grid.isConnected) _refresh(grid);
  };
  window.addEventListener('feature-download-state-changed', onFeatureDownloadState);

  const unsubIpc = window.electronAPI?.onPhoneTransferDownloadProgress?.((progress) => {
    _progress = progress;
    if (progress.complete) _refresh(grid);
  });
  _unsubscribeProgress = () => {
    window.removeEventListener('feature-download-state-changed', onFeatureDownloadState);
    if (typeof unsubIpc === 'function') unsubIpc();
  };
}
