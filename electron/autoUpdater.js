/**
 * Owns the application update lifecycle and keeps Electron-specific updater
 * details out of the main-process bootstrap.
 */
'use strict';

const { app, net } = require('electron');
const { autoUpdater, CancellationToken } = require('electron-updater');
const https = require('https');
const updaterStore = require('./updaterStore');

const DEV_UPDATER_FLAG = 'TOOLCEO_ENABLE_UPDATER';
const MOCK_VERSION_FLAG = 'TOOLCEO_UPDATER_MOCK_VERSION';
const RECONNECT_POLL_MS = 5000;

let mainWindow = null;
let initialized = false;
let checkTimer = null;
let status = {
  state: 'idle',
  version: null,
  releaseDate: null,
  releaseNotes: null,
  sizeBytes: null,
  progress: null,
  error: null,
};

/** True when the in-flight check was started by the user, so results may interrupt with a toast. */
let announceNextResult = false;

/** True when electron-updater holds release metadata in memory, which downloading requires. */
let hasLiveUpdateInfo = false;
let activeDownloadToken = null;
let cancelRequested = false;
let reconnectTimer = null;

function compareVersions(left, right) {
  const parts = (value) => String(value || '0').split('-')[0].split('.').map((segment) => Number(segment) || 0);
  const a = parts(left);
  const b = parts(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (a[index] || 0) - (b[index] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Records which newer release exists so the Update page can show the download card
 * immediately on the next launch, before any network check has run.
 */
function rememberDetectedVersion() {
  if (!canUseUpdater() || !status.version) return;
  updaterStore.write({
    schemaVersion: updaterStore.SCHEMA_VERSION,
    detectedVersion: status.version,
    detectedSizeBytes: status.sizeBytes || null,
    detectedReleaseDate: status.releaseDate || null,
    detectedAt: Date.now(),
    installedBaseline: app.getVersion(),
  });
}

function hydratePersistedUpdate() {
  const record = updaterStore.read();
  if (!record) return;

  if (compareVersions(record.detectedVersion, app.getVersion()) <= 0) {
    updaterStore.clear();
    setStatus({ state: 'up-to-date', version: app.getVersion(), progress: null, error: null });
    return;
  }

  // A previously downloaded installer is never re-offered for install from disk: the
  // cached file cannot be confirmed without private APIs. The live check re-raises
  // update-downloaded through the normal event path if it really is still there.
  setStatus({
    state: 'available',
    version: record.detectedVersion,
    releaseDate: record.detectedReleaseDate || null,
    sizeBytes: record.detectedSizeBytes || null,
    progress: null,
    error: null,
  });
}

function stopReconnectPoll() {
  if (!reconnectTimer) return;
  clearInterval(reconnectTimer);
  reconnectTimer = null;
}

/**
 * Mirrors the module-download recovery loop in main.js: announce the drop, then poll
 * for connectivity and restart the transfer. NSIS downloads are whole-file, so this
 * retries from zero rather than resuming.
 */
function beginReconnectPoll(reason) {
  stopReconnectPoll();
  setStatus({ state: 'available', progress: null, error: null });
  send('updater:connection-status', { reason, announce: true });
  reconnectTimer = setInterval(() => {
    if (!net.isOnline()) return;
    stopReconnectPoll();
    send('updater:connection-status', { reason: 'connection-restored', announce: true });
    void startDownload();
  }, RECONNECT_POLL_MS);
}

function canUseUpdater() {
  return Boolean(app.isPackaged || process.env[MOCK_VERSION_FLAG] || process.env[DEV_UPDATER_FLAG] === 'true');
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function serializableReleaseNotes(releaseNotes) {
  if (Array.isArray(releaseNotes)) {
    return releaseNotes.map((note) => ({
      version: note.version,
      note: note.note,
    }));
  }
  return releaseNotes || null;
}

/**
 * electron-updater only reports total bytes once a transfer is under way, and NSIS
 * metadata carries no size field, so the installer length is taken from the release
 * asset itself. Redirects are followed to stay correct on GitHub's signed CDN URLs.
 */
const assetLengthCache = new Map();

function requestContentLength(url, redirectsLeft = 3) {
  return new Promise((resolve) => {
    let request;
    try {
      request = https.request(url, { method: 'HEAD' }, (response) => {
        const length = Number(response.headers['content-length']);
        if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location && redirectsLeft > 0) {
          resolve(requestContentLength(new URL(response.headers.location, url).toString(), redirectsLeft - 1));
          return;
        }
        response.resume();
        resolve(Number.isFinite(length) && length > 0 ? length : null);
      });
    } catch (_) {
      resolve(null);
      return;
    }
    request.on('error', () => resolve(null));
    request.end();
  });
}

async function resolveUpdateSizeBytes(info) {
  if (!info) return null;

  const declared = (Array.isArray(info.files) ? info.files : []).find((file) => Number.isFinite(file?.size) && file.size > 0);
  if (declared) return declared.size;

  const windowsPackage = info.packages && Object.values(info.packages)[0];
  if (Number.isFinite(windowsPackage?.size) && windowsPackage.size > 0) return windowsPackage.size;

  const url = (Array.isArray(info.files) ? info.files : []).map((file) => file?.url).find(Boolean);
  if (!url) return null;

  if (assetLengthCache.has(url)) return assetLengthCache.get(url);
  const length = await requestContentLength(url);
  if (length) assetLengthCache.set(url, length);
  return length;
}

function setStatus(next) {
  status = { ...status, ...next };
  return getStatus();
}

function getStatus() {
  return { ...status, updaterEnabled: Boolean(canUseUpdater()) };
}

function handleError(error) {
  const message = error && error.message ? error.message : String(error || 'Unknown update error');
  stopReconnectPoll();
  setStatus({ state: 'error', error: message });
  send('updater:error', { message, announce: announceNextResult });
}

function initialize(window) {
  mainWindow = window;
  if (initialized) return getStatus();

  initialized = true;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  if (canUseUpdater()) hydratePersistedUpdate();

  autoUpdater.on('checking-for-update', () => {
    setStatus({ state: 'checking', error: null });
  });

  autoUpdater.on('update-available', (info) => {
    const update = {
      version: info.version || null,
      releaseDate: info.releaseDate || null,
      releaseNotes: serializableReleaseNotes(info.releaseNotes),
      sizeBytes: null,
    };
    hasLiveUpdateInfo = true;
    setStatus({ state: 'available', ...update, progress: null, error: null });
    rememberDetectedVersion();
    send('updater:update-available', { ...update, announce: announceNextResult });
    announceNextResult = false;

    void resolveUpdateSizeBytes(info).then((sizeBytes) => {
      if (!sizeBytes || status.state !== 'available') return;
      setStatus({ sizeBytes });
      rememberDetectedVersion();
      send('updater:update-available', { version: status.version, sizeBytes });
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    hasLiveUpdateInfo = false;
    stopReconnectPoll();
    updaterStore.clear();
    setStatus({ state: 'up-to-date', version: info.version || null, progress: null, error: null });
    send('updater:update-not-available', { version: info.version || null, announce: announceNextResult });
    announceNextResult = false;
  });

  autoUpdater.on('download-progress', (progress) => {
    const update = {
      percent: progress.percent || 0,
      bytesPerSecond: progress.bytesPerSecond || 0,
      transferred: progress.transferred || 0,
      total: progress.total || 0,
    };
    setStatus({ state: 'downloading', progress: update, error: null });
    send('updater:download-progress', update);
  });

  autoUpdater.on('update-downloaded', (info) => {
    const update = { version: info.version || status.version || null };
    stopReconnectPoll();
    setStatus({ state: 'ready_to_install', ...update, progress: null, error: null });
    send('updater:update-downloaded', update);
  });

  autoUpdater.on('error', handleError);
  return getStatus();
}

async function checkForUpdates({ announce = false } = {}) {
  announceNextResult = Boolean(announce);

  if (!canUseUpdater()) {
    return setStatus({ state: 'disabled', error: null });
  }

  const mockVersion = process.env[MOCK_VERSION_FLAG];
  if (mockVersion) {
    const update = { version: mockVersion, releaseDate: null, releaseNotes: null };
    setStatus({ state: 'available', ...update, progress: null, error: null });
    send('updater:update-available', { ...update, announce: announceNextResult });
    announceNextResult = false;
    return getStatus();
  }

  if (!net.isOnline()) {
    // Leaves whatever state was already known (including a restored card) untouched.
    send('updater:connection-status', { reason: 'offline', announce: announceNextResult });
    announceNextResult = false;
    return getStatus();
  }

  try {
    setStatus({ state: 'checking', error: null });
    await autoUpdater.checkForUpdates();
  } catch (error) {
    handleError(error);
    announceNextResult = false;
  }
  return getStatus();
}

async function startDownload() {
  if (!canUseUpdater()) return setStatus({ state: 'disabled', error: null });
  if (status.state !== 'available') return getStatus();

  const mockVersion = process.env[MOCK_VERSION_FLAG];
  if (mockVersion) {
    const total = 10 * 1024 * 1024;
    const start = { percent: 0, bytesPerSecond: 2 * 1024 * 1024, transferred: 0, total };
    setStatus({ state: 'downloading', progress: start, error: null });
    send('updater:download-progress', start);
    await new Promise((resolve) => setTimeout(resolve, 180));
    const midway = { percent: 65, bytesPerSecond: 2 * 1024 * 1024, transferred: Math.round(total * 0.65), total };
    setStatus({ state: 'downloading', progress: midway });
    send('updater:download-progress', midway);
    await new Promise((resolve) => setTimeout(resolve, 180));
    const complete = { percent: 100, bytesPerSecond: 2 * 1024 * 1024, transferred: total, total };
    send('updater:download-progress', complete);
    setStatus({ state: 'ready_to_install', version: mockVersion, progress: null, error: null });
    send('updater:update-downloaded', { version: mockVersion });
    return getStatus();
  }

  if (!net.isOnline()) {
    send('updater:connection-status', { reason: 'offline', announce: true, fromDownload: true });
    return getStatus();
  }

  if (!hasLiveUpdateInfo) {
    // A card restored from disk has no release metadata in this process, and
    // electron-updater refuses to download without a check first.
    const checked = await checkForUpdates({ announce: false });
    if (checked.state !== 'available') return checked;
  }

  cancelRequested = false;
  activeDownloadToken = new CancellationToken();
  try {
    setStatus({ state: 'downloading', error: null });
    await autoUpdater.downloadUpdate(activeDownloadToken);
  } catch (error) {
    // electron-updater suppresses the error event for a cancellation, so nothing here
    // would notify the user by itself.
    if (cancelRequested) return getStatus();
    if (!net.isOnline()) beginReconnectPoll('connection-lost');
    else handleError(error);
  } finally {
    activeDownloadToken = null;
  }
  return getStatus();
}

function cancelDownload() {
  if (status.state !== 'downloading') return getStatus();

  cancelRequested = true;
  if (activeDownloadToken) activeDownloadToken.cancel();
  stopReconnectPoll();
  setStatus({ state: 'available', progress: null, error: null });
  send('updater:download-cancelled', { version: status.version });
  return getStatus();
}

function quitAndInstall() {
  if (status.state !== 'ready_to_install') return getStatus();
  autoUpdater.quitAndInstall(false, true);
  return getStatus();
}

function scheduleInitialCheck(delayMs = 6000) {
  if (checkTimer) clearTimeout(checkTimer);
  checkTimer = setTimeout(() => {
    checkTimer = null;
    void checkForUpdates({ announce: false });
  }, delayMs);
}

module.exports = {
  cancelDownload,
  checkForUpdates,
  getStatus,
  initialize,
  quitAndInstall,
  scheduleInitialCheck,
  startDownload,
};
