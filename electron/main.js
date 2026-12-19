/**
 * electron/main.js
 *
 * ToolCEO Electron main process — cross-platform .tceo file association.
 *
 * Platform coverage:
 *  Windows  – HKCU registry via `reg add` (no admin required)
 *  macOS    – app.on('open-file') + electron-builder Info.plist config
 *  Linux    – ~/.local/share/mime + ~/.local/share/applications .desktop file
 *             via xdg-mime / update-mime-database
 *
 * Common to all platforms:
 *  - Single-instance lock (second-instance event relays .tceo path to renderer)
 *  - process.argv scanning at cold-start
 *  - IPC 'vault-file-open' → renderer with { filePath }
 */

'use strict';

const { app, BrowserWindow, clipboard, ipcMain, desktopCapturer, dialog, nativeImage, net, Notification, powerSaveBlocker, shell, screen, session } = require('electron');
const path      = require('path');
const fs        = require('fs');
const os        = require('os');
const https     = require('https');
const http      = require('http');
const {
  extractYouTubeFastInfo,
  extractYouTubeSabrContext,
  startSabrBridgeServer,
  getSabrBridgeUrl,
} = require('./sabr_downloader');
const crypto    = require('crypto');
const AdmZip    = require('adm-zip');
const { autoUpdater } = require('electron-updater');
const { CancellationToken, CancellationError } = require('builder-util-runtime');
const historyDb = require('./database');
const { spawn, execFile, execFileSync } = require('child_process');

const APP_USER_MODEL_ID = 'com.nythris.toolceo';

// ─── App Auto-Updater State ──────────────────────────────────────────────────
const UPDATE_DISCONNECT_ABORT_MS = 25000; // Wait 25s on connection loss before pausing download
const UPDATE_RECONNECT_POLL_MS   = 2000;
const UPDATE_CONNECTIVITY_URL    = 'https://github.com';

let _updaterInitialized = false;
let _isSilentUpdateCheck = false;
let _autoStartDownloadOnAvailable = false;
let _hasCheckedWithUpdater = false;
let _isDownloadingUpdate = false;
let _isUpdatePaused = false;
let _lastTransferredBytes = 0;
let _lastTotalBytes = 0;
let _lastPercent = 0;
let _updateCancellationToken = null;
let _updateMonitorTimer = null;
let _lastDownloadProgressAt = 0;
let _disconnectDetectedAt = 0;
let _updateDownloadInfo = null; // { version, tag, fileName, downloadUrl, sha512, totalSize }
let _activeUpdateRequest = null; // { req, res, writeStream, cancelled }
let _updaterState = {
  status: 'idle', // 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'paused' | 'downloaded' | 'aborted' | 'offline-available' | 'offline' | 'error'
  currentVersion: app.getVersion(),
  availableVersion: null,
  percent: 0,
  transferred: 0,
  total: 0,
  bytesPerSecond: 0,
  offline: false,
  connectionLost: false,
  error: null,
};

function _getUpdaterCachePath() {
  return path.join(app.getPath('userData'), 'updater-cache.json');
}

function _readUpdaterCache() {
  try {
    const raw = fs.readFileSync(_getUpdaterCachePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) {
    return null;
  }
}

function _writeUpdaterCache(payload) {
  const cachePath = _getUpdaterCachePath();
  try {
    if (!payload) {
      if (fs.existsSync(cachePath)) fs.unlinkSync(cachePath);
      return;
    }
    const next = typeof payload === 'string'
      ? { availableVersion: String(payload) }
      : { ...payload };
    fs.writeFileSync(cachePath, JSON.stringify(next), 'utf8');
  } catch (_) {}
}

function _isNewerVersion(candidate, current) {
  if (!candidate || !current) return false;
  const parse = (v) => String(v).replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const a = parse(candidate);
  const b = parse(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff > 0) return true;
    if (diff < 0) return false;
  }
  return false;
}

async function _isAppOnline() {
  if (!net.isOnline()) return false;
  return _checkInternetConnection(UPDATE_CONNECTIVITY_URL, 3500);
}

function _stopUpdateMonitor() {
  if (_updateMonitorTimer) {
    clearInterval(_updateMonitorTimer);
    _updateMonitorTimer = null;
  }
  _disconnectDetectedAt = 0;
}

function _formatUpdaterError(err, fallback = 'Unable to check for updates right now. Please try again later.') {
  const raw = String(err?.message || err || '').trim();
  if (!raw) return fallback;
  if (/Cannot find latest\.yml/i.test(raw) || /HttpError:\s*404/i.test(raw)) {
    return 'No update package is available right now. Please try again later.';
  }
  if (/ERR_INTERNET_DISCONNECTED|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::ERR_/i.test(raw)) {
    return 'Unable to reach the update server. Check your internet connection and try again.';
  }
  return fallback;
}

function _sendUpdaterEvent(patch) {
  _updaterState = { ..._updaterState, ...patch, currentVersion: app.getVersion() };
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send('updater:event', _updaterState); } catch (_) {}
  }
}

function _isTransientNetworkError(err) {
  const msg = String(err?.message || err || '');
  return /ERR_INTERNET_DISCONNECTED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNABORTED|EPIPE|ERR_NETWORK|socket hang up|network|timed out|aborted/i.test(msg);
}

function _getPendingUpdatesDir() {
  return path.join(app.getPath('userData'), 'pending-updates');
}

function _resolveUpdateDownloadInfo(info) {
  if (!info || !info.version) return null;
  const version = String(info.version);
  const files = Array.isArray(info.files) ? info.files : [];
  const exeEntry = files.find((f) => f && typeof f.url === 'string' && /\.exe(\?|$)/i.test(f.url)) || files[0] || null;
  const rawUrl = exeEntry?.url || info.path || '';
  const cleanName = rawUrl ? path.basename(rawUrl.split('?')[0]) : `ToolCEO-Setup-${version}.exe`;
  const fileName = cleanName.replace(/ /g, '-');
  const tag = info.tag || `v${version}`;
  const downloadUrl = /^https?:\/\//i.test(rawUrl)
    ? rawUrl
    : `https://github.com/NomanRafique01/ToolCEO/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(fileName)}`;
  return {
    version,
    tag,
    fileName,
    downloadUrl,
    sha512: exeEntry?.sha512 || info.sha512 || null,
    totalSize: Number(exeEntry?.size) || 0,
  };
}

function _abortActiveUpdateRequest() {
  const active = _activeUpdateRequest;
  _activeUpdateRequest = null;
  if (!active) return;
  active.cancelled = true;
  try { active.res?.destroy(); } catch (_) {}
  try { active.req?.destroy(); } catch (_) {}
  try { active.writeStream?.end(); } catch (_) {}
}

function _verifyFileSha512(filePath, expectedBase64) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => {
      const actual = hash.digest('base64');
      resolve(actual === expectedBase64);
    });
    stream.on('error', reject);
  });
}

async function _downloadUpdateResumable(info, isResume = false) {
  const pendingDir = _getPendingUpdatesDir();
  fs.mkdirSync(pendingDir, { recursive: true });

  // Remove stale files from older update versions
  try {
    for (const entry of fs.readdirSync(pendingDir)) {
      if (entry !== info.fileName && entry !== `${info.fileName}.part`) {
        try { fs.rmSync(path.join(pendingDir, entry), { force: true }); } catch (_) {}
      }
    }
  } catch (_) {}

  const destPath = path.join(pendingDir, info.fileName);
  const partPath = `${destPath}.part`;

  if (fs.existsSync(destPath)) {
    const valid = info.sha512
      ? await _verifyFileSha512(destPath, info.sha512).catch(() => false)
      : (info.totalSize > 0 && fs.statSync(destPath).size === info.totalSize);
    if (valid) return destPath;
    try { fs.unlinkSync(destPath); } catch (_) {}
  }

  let existingBytes = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
  if (info.totalSize > 0 && existingBytes > info.totalSize) {
    try { fs.unlinkSync(partPath); } catch (_) {}
    existingBytes = 0;
  }

  if (info.totalSize > 0 && existingBytes === info.totalSize) {
    const valid = info.sha512 ? await _verifyFileSha512(partPath, info.sha512).catch(() => false) : true;
    if (valid) {
      fs.renameSync(partPath, destPath);
      return destPath;
    }
    try { fs.unlinkSync(partPath); } catch (_) {}
    existingBytes = 0;
  }

  _lastTransferredBytes = existingBytes;
  if (info.totalSize > 0) {
    _lastTotalBytes = info.totalSize;
    _lastPercent = Math.min(99, (existingBytes / info.totalSize) * 100);
  }
  if (!isResume) {
    _sendUpdaterEvent({
      status: 'downloading',
      availableVersion: info.version,
      percent: _lastPercent,
      transferred: _lastTransferredBytes,
      total: _lastTotalBytes,
      bytesPerSecond: 0,
      offline: false,
      connectionLost: false,
      error: null,
    });
  }

  const headers = { 'User-Agent': 'ToolCEO/1.0' };
  if (existingBytes > 0) {
    headers['Range'] = `bytes=${existingBytes}-`;
  }

  let { res, req } = await _httpsGetFollow(info.downloadUrl, headers);
  if (res.statusCode === 416 && existingBytes > 0) {
    res.resume();
    try { fs.unlinkSync(partPath); } catch (_) {}
    existingBytes = 0;
    ({ res, req } = await _httpsGetFollow(info.downloadUrl, { 'User-Agent': 'ToolCEO/1.0' }));
  }

  if (res.statusCode >= 400) {
    res.resume();
    throw new Error(`HTTP ${res.statusCode}`);
  }

  const isPartial = res.statusCode === 206 && existingBytes > 0;
  const contentLength = parseInt(res.headers['content-length'] || '0', 10);
  let received = isPartial ? existingBytes : 0;
  const total = isPartial
    ? (contentLength > 0 ? existingBytes + contentLength : info.totalSize)
    : (contentLength > 0 ? contentLength : info.totalSize);

  const writeFlag = isPartial ? 'a' : 'w';
  const writeStream = fs.createWriteStream(partPath, { flags: writeFlag });
  const active = { req, res, writeStream, cancelled: false };
  _activeUpdateRequest = active;

  let lastEmitAt = 0;
  let sampleTime = Date.now();
  let sampleBytes = received;
  let bytesPerSecond = 0;

  await new Promise((resolve, reject) => {
    let settled = false;
    let streamEnded = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (_activeUpdateRequest === active) _activeUpdateRequest = null;
      res.removeAllListeners();
      req.removeAllListeners();
      if (err) reject(err);
      else resolve();
    };

    res.on('data', (chunk) => {
      if (active.cancelled) {
        finish(new CancellationError());
        return;
      }
      _lastDownloadProgressAt = Date.now();
      const wasWaitingOrPaused = _isUpdatePaused || _disconnectDetectedAt !== 0 || _updaterState.connectionLost || _updaterState.status === 'paused';
      _isUpdatePaused = false;
      _disconnectDetectedAt = 0;
      if (wasWaitingOrPaused) {
        lastEmitAt = 0;
      }

      received += chunk.length;
      if (!writeStream.write(chunk)) {
        res.pause();
        writeStream.once('drain', () => {
          if (!active.cancelled) res.resume();
        });
      }

      const now = Date.now();
      const dt = (now - sampleTime) / 1000;
      if (dt >= 0.5) {
        bytesPerSecond = Math.max(0, Math.round((received - sampleBytes) / dt));
        sampleTime = now;
        sampleBytes = received;
      }

      _lastTransferredBytes = Math.max(_lastTransferredBytes, received);
      _lastTotalBytes = total || _lastTotalBytes;
      _lastPercent = _lastTotalBytes > 0
        ? Math.min(99, (_lastTransferredBytes / _lastTotalBytes) * 100)
        : _lastPercent;

      if (now - lastEmitAt >= 150) {
        lastEmitAt = now;
        _sendUpdaterEvent({
          status: 'downloading',
          availableVersion: info.version,
          percent: _lastPercent,
          transferred: _lastTransferredBytes,
          total: _lastTotalBytes,
          bytesPerSecond,
          offline: false,
          connectionLost: false,
          error: null,
        });
      }
    });

    res.on('end', () => {
      streamEnded = true;
      writeStream.end();
    });

    res.on('close', () => {
      if (!streamEnded && !active.cancelled && !settled) {
        writeStream.end(() => finish(new Error('ECONNRESET: connection closed before download completed')));
      }
    });

    res.on('error', (err) => {
      writeStream.end(() => finish(active.cancelled ? new CancellationError() : err));
    });

    req.on('error', (err) => {
      writeStream.end(() => finish(active.cancelled ? new CancellationError() : err));
    });

    writeStream.on('finish', () => {
      if (active.cancelled) {
        finish(new CancellationError());
      } else if (!streamEnded || (total > 0 && received < total)) {
        finish(new Error('ECONNRESET: download incomplete'));
      } else {
        finish(null);
      }
    });

    writeStream.on('error', (err) => {
      finish(err);
    });
  });

  if (info.sha512) {
    const valid = await _verifyFileSha512(partPath, info.sha512);
    if (!valid) {
      try { fs.unlinkSync(partPath); } catch (_) {}
      const err = new Error('Downloaded update failed SHA-512 verification.');
      err.code = 'ERR_CHECKSUM_MISMATCH';
      throw err;
    }
  }

  fs.renameSync(partPath, destPath);
  return destPath;
}

function _pauseAppUpdateDownload() {
  _isDownloadingUpdate = false;
  _isUpdatePaused = true;
  _abortActiveUpdateRequest();
  const token = _updateCancellationToken;
  _updateCancellationToken = null;
  if (token) {
    try { token.cancel(); } catch (_) {}
  }
  _sendUpdaterEvent({
    status: 'paused',
    availableVersion: _updaterState.availableVersion,
    percent: _lastPercent,
    transferred: _lastTransferredBytes,
    total: _lastTotalBytes,
    bytesPerSecond: 0,
    offline: true,
    connectionLost: true,
    error: null,
  });
}

function _startUpdateMonitor() {
  _lastDownloadProgressAt = Date.now();
  if (_updateMonitorTimer) return;
  _disconnectDetectedAt = 0;
  let checking = false;

  _updateMonitorTimer = setInterval(async () => {
    if (!_isDownloadingUpdate && !_isUpdatePaused) {
      _stopUpdateMonitor();
      return;
    }
    if (checking) return;
    checking = true;
    try {
      const msSinceProgress = Date.now() - _lastDownloadProgressAt;
      if (_isDownloadingUpdate && _disconnectDetectedAt === 0 && net.isOnline() && msSinceProgress < 4000) {
        return;
      }

      const online = await _isAppOnline();
      if (!_isDownloadingUpdate && !_isUpdatePaused) return;

      if (online) {
        if (_disconnectDetectedAt !== 0 || _isUpdatePaused) {
          if (_activeUpdateRequest) {
            _abortActiveUpdateRequest();
          }
          _startAppUpdateDownload(true).catch(() => {});
        }
        return;
      }

      if (_isUpdatePaused) {
        return;
      }

      if (_disconnectDetectedAt === 0) {
        _abortActiveUpdateRequest();
        _disconnectDetectedAt = Date.now();
        _sendUpdaterEvent({ connectionLost: true, offline: true });
      } else if (Date.now() - _disconnectDetectedAt >= UPDATE_DISCONNECT_ABORT_MS) {
        _pauseAppUpdateDownload();
      }
    } finally {
      checking = false;
    }
  }, UPDATE_RECONNECT_POLL_MS);
}

async function _startAppUpdateDownload(isResume = false) {
  if (!app.isPackaged && !fs.existsSync(path.join(__dirname, '..', 'dev-app-update.yml'))) {
    return { ok: false, error: 'Updates can only be downloaded in packaged builds.' };
  }

  const online = await _isAppOnline();
  if (!online) {
    if (isResume || _isDownloadingUpdate || _isUpdatePaused) {
      _isDownloadingUpdate = false;
      _isUpdatePaused = true;
      _startUpdateMonitor();
      _sendUpdaterEvent({
        status: 'paused',
        availableVersion: _updaterState.availableVersion,
        percent: _lastPercent,
        transferred: _lastTransferredBytes,
        total: _lastTotalBytes,
        bytesPerSecond: 0,
        offline: true,
        connectionLost: true,
        error: null,
      });
      return { ok: false, reason: 'offline' };
    }
    const cached = _readUpdaterCache();
    const knownVersion = _updaterState.availableVersion ||
      (cached?.availableVersion && _isNewerVersion(cached.availableVersion, app.getVersion()) ? cached.availableVersion : null);
    if (knownVersion) {
      _sendUpdaterEvent({
        status: 'offline-available',
        availableVersion: knownVersion,
        percent: 0,
        bytesPerSecond: 0,
        offline: true,
        connectionLost: false,
        error: null,
      });
    } else {
      _sendUpdaterEvent({
        status: 'offline',
        availableVersion: null,
        percent: 0,
        bytesPerSecond: 0,
        offline: true,
        connectionLost: false,
        error: null,
      });
    }
    return { ok: false, reason: 'offline', error: 'You are currently offline.' };
  }

  if (!isResume && _isDownloadingUpdate && (_activeUpdateRequest || autoUpdater.downloadPromise)) {
    return { ok: true, alreadyDownloading: true };
  }

  if (isResume && _activeUpdateRequest) {
    _abortActiveUpdateRequest();
  }

  try {
    if (!_hasCheckedWithUpdater || !_updateDownloadInfo) {
      _autoStartDownloadOnAvailable = false;
      await autoUpdater.checkForUpdates();
    }
    if (!_updaterState.availableVersion) {
      return { ok: false, reason: 'not-available' };
    }

    _isDownloadingUpdate = true;
    _isUpdatePaused = false;
    _startUpdateMonitor();

    if (_updateDownloadInfo && _updateDownloadInfo.downloadUrl) {
      const downloadedFile = await _downloadUpdateResumable(_updateDownloadInfo, isResume);
      _stopUpdateMonitor();
      _isDownloadingUpdate = false;
      _isUpdatePaused = false;
      const ver = _updateDownloadInfo.version;
      const total = _lastTotalBytes || _updateDownloadInfo.totalSize || 0;
      _lastTransferredBytes = 0;
      _lastTotalBytes = 0;
      _lastPercent = 0;
      _writeUpdaterCache({
        availableVersion: ver,
        downloadedVersion: ver,
        downloadedFile,
      });
      _sendUpdaterEvent({
        status: 'downloaded',
        availableVersion: ver,
        percent: 100,
        transferred: total,
        total,
        bytesPerSecond: 0,
        offline: false,
        connectionLost: false,
        error: null,
      });
      return { ok: true };
    }

    const token = new CancellationToken();
    _updateCancellationToken = token;
    _sendUpdaterEvent({
      status: 'downloading',
      percent: _lastPercent,
      transferred: _lastTransferredBytes,
      total: _lastTotalBytes,
      bytesPerSecond: 0,
      offline: false,
      connectionLost: false,
      error: null,
    });
    await autoUpdater.downloadUpdate(token);
    return { ok: true };
  } catch (err) {
    _isSilentUpdateCheck = false;
    if (err instanceof CancellationError || tokenIsCancelled(err)) {
      return { ok: false, aborted: true };
    }
    // Keep monitor alive on disconnect or transient network errors so resume always triggers when online
    const stillOnline = await _isAppOnline();
    if ((!stillOnline || _isTransientNetworkError(err)) && (_isDownloadingUpdate || _isUpdatePaused || isResume)) {
      _isDownloadingUpdate = true;
      _isUpdatePaused = false;
      if (_disconnectDetectedAt === 0) {
        _disconnectDetectedAt = Date.now();
      }
      _startUpdateMonitor();
      _sendUpdaterEvent({ connectionLost: true, offline: !stillOnline });
      return { ok: false, reason: 'connection-lost' };
    }
    _stopUpdateMonitor();
    _isDownloadingUpdate = false;
    _isUpdatePaused = false;
    _updateCancellationToken = null;
    const msg = _formatUpdaterError(err, 'Failed to download update.');
    _sendUpdaterEvent({ status: 'error', connectionLost: false, error: msg });
    return { ok: false, error: msg };
  }
}

function tokenIsCancelled(err) {
  return Boolean(err && typeof err.message === 'string' && /cancel/i.test(err.message));
}

function _initAutoUpdater() {
  if (_updaterInitialized) return;
  _updaterInitialized = true;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;

  const cached = _readUpdaterCache();
  if (cached?.downloadedVersion) {
    if (
      _isNewerVersion(cached.downloadedVersion, app.getVersion()) &&
      cached.downloadedFile &&
      fs.existsSync(cached.downloadedFile)
    ) {
      _updaterState = {
        ..._updaterState,
        status: 'downloaded',
        availableVersion: cached.downloadedVersion,
        percent: 100,
        bytesPerSecond: 0,
        offline: false,
        connectionLost: false,
        error: null,
      };
    } else if (!_isNewerVersion(cached.downloadedVersion, app.getVersion())) {
      _writeUpdaterCache(null);
    }
  }
  try {
    autoUpdater.setFeedURL({
      provider: 'github',
      owner: 'NomanRafique01',
      repo: 'ToolCEO',
    });
  } catch (_) {}

  autoUpdater.on('checking-for-update', () => {
    if (!_isSilentUpdateCheck) {
      _sendUpdaterEvent({ status: 'checking', offline: false, connectionLost: false, error: null });
    }
  });

  autoUpdater.on('update-available', (info) => {
    _hasCheckedWithUpdater = true;
    _isSilentUpdateCheck = false;
    const ver = info?.version || null;
    if (ver) _writeUpdaterCache(ver);

    _updateDownloadInfo = _resolveUpdateDownloadInfo(info);
    let initialTransferred = 0;
    let initialTotal = _updateDownloadInfo?.totalSize || 0;
    let initialPercent = 0;
    if (_updateDownloadInfo) {
      const partPath = path.join(_getPendingUpdatesDir(), `${_updateDownloadInfo.fileName}.part`);
      if (fs.existsSync(partPath)) {
        try {
          initialTransferred = fs.statSync(partPath).size;
          if (initialTotal > 0) {
            initialPercent = Math.min(99, (initialTransferred / initialTotal) * 100);
          }
        } catch (_) {}
      }
    }
    _lastTransferredBytes = initialTransferred;
    _lastTotalBytes = initialTotal;
    _lastPercent = initialPercent;

    _sendUpdaterEvent({
      status: 'available',
      availableVersion: ver,
      percent: initialPercent,
      transferred: initialTransferred,
      total: initialTotal,
      bytesPerSecond: 0,
      offline: false,
      connectionLost: false,
      error: null,
    });

    if (_autoStartDownloadOnAvailable) {
      _autoStartDownloadOnAvailable = false;
      _startAppUpdateDownload().catch(() => {});
    }
  });

  autoUpdater.on('update-not-available', () => {
    _hasCheckedWithUpdater = true;
    _isSilentUpdateCheck = false;
    _autoStartDownloadOnAvailable = false;
    _writeUpdaterCache(null);
    _sendUpdaterEvent({
      status: 'not-available',
      availableVersion: null,
      percent: 0,
      bytesPerSecond: 0,
      offline: false,
      connectionLost: false,
      error: null,
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    _lastDownloadProgressAt = Date.now();
    _isUpdatePaused = false;
    if (_disconnectDetectedAt !== 0) {
      _disconnectDetectedAt = 0;
    }
    _lastPercent = Math.max(_lastPercent, progress?.percent || 0);
    _lastTransferredBytes = Math.max(_lastTransferredBytes, progress?.transferred || 0);
    _lastTotalBytes = progress?.total || _lastTotalBytes;
    _sendUpdaterEvent({
      status: 'downloading',
      percent: _lastPercent,
      transferred: _lastTransferredBytes,
      total: _lastTotalBytes,
      bytesPerSecond: progress?.bytesPerSecond || 0,
      offline: false,
      connectionLost: false,
      error: null,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    _stopUpdateMonitor();
    _isDownloadingUpdate = false;
    _isUpdatePaused = false;
    _lastTransferredBytes = 0;
    _lastTotalBytes = 0;
    _lastPercent = 0;
    _updateCancellationToken = null;
    const ver = info?.version || _updaterState.availableVersion;
    _writeUpdaterCache({
      availableVersion: ver,
      downloadedVersion: ver,
      downloadedFile: info?.downloadedFile || null,
    });
    _sendUpdaterEvent({
      status: 'downloaded',
      availableVersion: ver,
      percent: 100,
      bytesPerSecond: 0,
      offline: false,
      connectionLost: false,
      error: null,
    });
  });

  autoUpdater.on('error', (err) => {
    if (err instanceof CancellationError || tokenIsCancelled(err)) {
      return;
    }
    if (_isDownloadingUpdate) {
      // Wait for the connection monitor's 12s grace period before aborting
      if (_disconnectDetectedAt === 0) {
        _disconnectDetectedAt = Date.now();
        _sendUpdaterEvent({ connectionLost: true, offline: !net.isOnline() });
      }
      return;
    }
    const wasSilent = _isSilentUpdateCheck;
    _isSilentUpdateCheck = false;
    _autoStartDownloadOnAvailable = false;
    if (wasSilent) {
      // Do not surface background startup check errors to the UI
      return;
    }
    _sendUpdaterEvent({
      status: 'error',
      connectionLost: false,
      error: _formatUpdaterError(err, 'Unable to check for updates.'),
    });
  });
}

async function _runSilentUpdateCheck() {
  const cached = _readUpdaterCache();
  if (cached?.downloadedVersion && !_isNewerVersion(cached.downloadedVersion, app.getVersion())) {
    _writeUpdaterCache(null);
  } else if (
    cached?.downloadedVersion &&
    _isNewerVersion(cached.downloadedVersion, app.getVersion()) &&
    cached.downloadedFile &&
    fs.existsSync(cached.downloadedFile)
  ) {
    _initAutoUpdater();
    _sendUpdaterEvent({
      status: 'downloaded',
      availableVersion: cached.downloadedVersion,
      percent: 100,
      bytesPerSecond: 0,
      offline: false,
      connectionLost: false,
      error: null,
    });
    return;
  }

  if (!app.isPackaged && !fs.existsSync(path.join(__dirname, '..', 'dev-app-update.yml'))) {
    return;
  }
  try {
    _initAutoUpdater();
    const online = await _isAppOnline();
    if (!online) {
      const cached = _readUpdaterCache();
      const cachedVer = cached?.availableVersion;
      if (cachedVer && _isNewerVersion(cachedVer, app.getVersion())) {
        _sendUpdaterEvent({
          status: 'offline-available',
          availableVersion: cachedVer,
          percent: 0,
          bytesPerSecond: 0,
          offline: true,
          connectionLost: false,
          error: null,
        });
      } else {
        if (cachedVer) _writeUpdaterCache(null);
        _sendUpdaterEvent({
          status: 'offline',
          availableVersion: null,
          percent: 0,
          bytesPerSecond: 0,
          offline: true,
          connectionLost: false,
          error: null,
        });
      }
      return;
    }

    _isSilentUpdateCheck = true;
    _autoStartDownloadOnAvailable = true;
    await autoUpdater.checkForUpdates();
  } catch (_) {
    _isSilentUpdateCheck = false;
    _autoStartDownloadOnAvailable = false;
  }
}
const PHONE_TRANSFER_DOWNLOAD_URL = 'https://github.com/NomanRafique01/ToolCEO_Modules/releases/download/v1.0.0/phone-transfer-feature-v2.0.2-win-x64.zip';
const PHONE_TRANSFER_ARCHIVE_NAME = 'phone-transfer-feature-v2.0.2-win-x64.zip';
const PHONE_TRANSFER_ARCHIVE_SHA256 = '0cc76faddb075430e7b035026535401c0fa8cfa1a45bbcab9d18a28403aa40cb';

// ─── CONSTANTS ─────────────────────────────────────────────────────────────────

const TCEO_EXT          = '.tceo';
const TCEO_MIME         = 'application/x-tceo';
const TCEO_PROG_ID      = 'ToolCEO.VaultFile';
const TCEO_FILE_DESC    = 'ToolCEO Vault File';
const IS_WIN            = process.platform === 'win32';
const IS_MAC            = process.platform === 'darwin';
const IS_LINUX          = process.platform === 'linux';

const RESOURCES_DIR     = path.join(__dirname, '..', 'resources');
const TCEO_FILE_ICON_RELATIVE = path.join('assets', 'icons', 'fileicon.ico');
const TCEO_FILE_ICON_PNG_RELATIVE = path.join('assets', 'icons', 'fileicon.png');
const TCEO_ICON_SOURCE_RELATIVE = path.join('assets', 'fileimage.png');
const APP_ICON_PNG_RELATIVE = path.join('assets', 'icon.png');
const TCEO_ICON_ICO     = path.join(RESOURCES_DIR, 'tceo-file-icon.ico');   // Windows
const TCEO_ICON_PNG     = path.join(RESOURCES_DIR, 'tceo-file-icon.png');   // Linux / macOS

// Linux paths (all in user home — no sudo needed)
const XDG_DATA_HOME     = process.env.XDG_DATA_HOME
                          || path.join(os.homedir(), '.local', 'share');
const LINUX_MIME_DIR    = path.join(XDG_DATA_HOME, 'mime', 'packages');
const LINUX_APPS_DIR    = path.join(XDG_DATA_HOME, 'applications');
const LINUX_MIME_FILE   = path.join(LINUX_MIME_DIR, 'application-x-tceo.xml');
const LINUX_DESKTOP     = path.join(LINUX_APPS_DIR, 'toolceo.desktop');
const LINUX_ICON_DEST   = path.join(XDG_DATA_HOME, 'icons', 'hicolor', '256x256', 'apps', 'toolceo.png');
const LINUX_MIME_ICON_DIR = path.join(XDG_DATA_HOME, 'icons', 'hicolor', '256x256', 'mimetypes');
const LINUX_MIME_ICON_DEST = path.join(LINUX_MIME_ICON_DIR, 'application-x-tceo.png');

// ─── STATE ─────────────────────────────────────────────────────────────────────

let mainWindow     = null;
let quickLaunchWindow = null;
let notifyBannerWindow = null;
let exitConfirmDesktopWindow = null;
let longScreenshotWindow = null;
let longScreenshotShieldWindows = [];
let longScreenshotShieldActive = false;
let longScreenshotWaitAborted = false;
let longScreenshotScrollProc = null;
let longScreenshotScrollReadyPromise = null;
let backendProcess = null;
let phoneTransferProcess = null;
let phoneTransferDownload = null;
let _allowWindowClose = false;
let _closeHandshakePending = false;

/** .tceo path queued before the window was ready (cold-start or second-instance). */
let _pendingVaultFile = null;
/** File path(s) queued via --quick-convert for headless floating square launch. */
let _pendingQuickConvertFiles = [];
let _quickConvertBatch = [];
let _quickConvertBatchTimer = null;
let _activeQuickLaunchFiles = [];
/**
 * True once the renderer has confirmed the exit (user pressed "Quit Anyway",
 * or nothing was busy). While false, window 'close' events are intercepted and
 * routed to the renderer's exit-confirmation overlay.
 */
let _exitConfirmed = false;

// ─── WINDOWS APP USER MODEL ID ───────────────────────────────────────────────
if (IS_WIN) {
  try {
    app.setAppUserModelId(APP_USER_MODEL_ID);
  } catch (_) {}
}

// ─── SINGLE-INSTANCE LOCK ─────────────────────────────────────────────────────

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  // Another instance is already running — it will receive our argv via the
  // second-instance event and handle the file.  Quit this ghost instance.
  app.quit();
  process.exit(0);
}

// ─── EXTRACT .tceo PATH FROM argv ─────────────────────────────────────────────

/**
 * Returns the first .tceo file path found in an argv array, or null.
 * Uses a plain string comparison — never require()s or import()s the path.
 * Skips Electron/Chromium flags (anything starting with '-').
 * @param {string[]} argv
 * @returns {string | null}
 */
function extractTceoPath(argv) {
  return argv.find(
    (arg) => !arg.startsWith('-') && arg.toLowerCase().endsWith(TCEO_EXT)
  ) || null;
}

function extractQuickConvertPaths(argv) {
  const results = [];
  const hasQuickFlag = argv.some((a) => a === '--quick-convert' || a.startsWith('--quick-convert='));
  if (!hasQuickFlag) return results;

  const appRoot = path.resolve(path.join(__dirname, '..'));
  const execPath = path.resolve(process.execPath);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg.startsWith('--quick-convert=')) {
      const val = arg.slice('--quick-convert='.length).replace(/^"|"$/g, '');
      if (val && !results.includes(val)) results.push(val);
      continue;
    }
    if (arg.startsWith('-')) continue;
    const resolved = path.resolve(arg);
    if (resolved === appRoot || resolved === execPath) continue;
    if (i === 0 && arg.toLowerCase().endsWith('.exe')) continue;
    if (!results.includes(arg)) results.push(arg);
  }
  return results;
}

function queueQuickConvertFiles(paths) {
  if (!paths || !paths.length) return;
  for (const p of paths) {
    if (p && !_quickConvertBatch.includes(p)) {
      _quickConvertBatch.push(p);
    }
  }
  if (_quickConvertBatchTimer) clearTimeout(_quickConvertBatchTimer);
  _quickConvertBatchTimer = setTimeout(() => {
    _quickConvertBatchTimer = null;
    const batch = _quickConvertBatch.slice();
    _quickConvertBatch = [];
    if (!batch.length) return;
    openQuickLaunchWindow(batch);
  }, 450);
}

// Capture any .tceo or --quick-convert path present at cold-start, before app is ready.
// In dev mode:      argv = [electron, '.', ...extra-args]
// In packaged mode: argv = [ToolCEO.exe, ...extra-args]
// Scan from index 1 so packaged mode (--quick-convert at argv[1]) is never skipped.
_pendingVaultFile = extractTceoPath(process.argv.slice(1));
_pendingQuickConvertFiles = extractQuickConvertPaths(process.argv.slice(1));

// ─── SECOND-INSTANCE: already running, user opened another .tceo or quick-convert ──

app.on('second-instance', (_event, commandLine) => {
  const quickPaths = extractQuickConvertPaths(commandLine);
  if (quickPaths.length) {
    if (app.isReady()) {
      queueQuickConvertFiles(quickPaths);
    } else {
      for (const p of quickPaths) {
        if (!_pendingQuickConvertFiles.includes(p)) _pendingQuickConvertFiles.push(p);
      }
    }
    return;
  }

  // commandLine[0] = exe, commandLine[1] = app dir (dev) or first real arg (packaged)
  // Search everything from index 1 onward for a .tceo path.
  const tceoPath = commandLine.find(
    (arg) => !arg.startsWith('-') && arg.toLowerCase().endsWith(TCEO_EXT)
  ) || null;

  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    if (tceoPath) sendVaultFileOpen(tceoPath);
  } else if (tceoPath) {
    _pendingVaultFile = tceoPath;
  }
});

// ─── macOS: open-file event ────────────────────────────────────────────────────
// On macOS, the OS sends this event (not argv) when a file is double-clicked.
// We must call event.preventDefault() or Electron ignores the event.

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (!filePath.toLowerCase().endsWith(TCEO_EXT)) return;

  if (mainWindow && mainWindow.webContents) {
    sendVaultFileOpen(filePath);
  } else {
    // App might not be fully ready yet (e.g., launched by file open at boot)
    _pendingVaultFile = filePath;
  }
});

// ─── SEND vault-file-open TO RENDERER ─────────────────────────────────────────

/**
 * Sends the vault-file-open IPC to the renderer.
 * Safe to call before the window is ready — queues the path if needed.
 * @param {string} filePath  Absolute path to the .tceo file
 */
function sendVaultFileOpen(filePath) {
  if (!mainWindow || !mainWindow.webContents) {
    _pendingVaultFile = filePath;
    return;
  }
  mainWindow.webContents.send('vault-file-open', { filePath });
  _pendingVaultFile = null;
}

// ─── GENERATE ICONS ───────────────────────────────────────────────────────────

/**
 * Creates vault icons from assets/icon.png using Jimp.
 *   Windows → resources/tceo-file-icon.ico  (PNG-in-ICO container)
 *   Linux   → resources/tceo-file-icon.png  (256×256 PNG)
 * Both paths are generated from the same source image.
 * This is non-blocking / best-effort — failures are logged and swallowed.
 */
async function ensureVaultIcons() {
  const sourcePath = getBundledAssetPath(TCEO_ICON_SOURCE_RELATIVE);
  const generatedIcoPath = getBundledAssetPath(TCEO_FILE_ICON_RELATIVE);
  const generatedPngPath = getBundledAssetPath(TCEO_FILE_ICON_PNG_RELATIVE);
  const needIco = IS_WIN && !fs.existsSync(TCEO_ICON_ICO);
  const needPng = (IS_LINUX || IS_MAC) && !fs.existsSync(TCEO_ICON_PNG);

  if (!needIco && !needPng) return;

  try {
    if (!fs.existsSync(RESOURCES_DIR)) {
      fs.mkdirSync(RESOURCES_DIR, { recursive: true });
    }

    if (needIco) {
      if (fs.existsSync(generatedIcoPath)) {
        fs.copyFileSync(generatedIcoPath, TCEO_ICON_ICO);
      } else {
        await writeMultiSizeIco(sourcePath, TCEO_ICON_ICO);
      }
      console.log('[tceo-icon] Windows icon generated:', TCEO_ICON_ICO);
    }

    if (needPng) {
      if (fs.existsSync(generatedPngPath)) {
        fs.copyFileSync(generatedPngPath, TCEO_ICON_PNG);
      } else {
        const sharp = require('sharp');
        await sharp(sourcePath)
          .resize(1024, 1024, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toFile(TCEO_ICON_PNG);
      }
      console.log('[tceo-icon] PNG icon generated:', TCEO_ICON_PNG);
    }
  } catch (err) {
    console.warn('[tceo-icon] Icon generation skipped:', err.message);
  }
}

async function writeMultiSizeIco(sourcePath, targetPath) {
  const sharp = require('sharp');
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = await Promise.all(sizes.map(async (size) => ({
    size,
    data: await sharp(sourcePath)
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer(),
  })));
  const headerSize = 6 + images.length * 16;
  const header = Buffer.alloc(headerSize);

  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  let offset = headerSize;
  images.forEach((image, index) => {
    const entry = 6 + index * 16;
    header[entry] = image.size === 256 ? 0 : image.size;
    header[entry + 1] = image.size === 256 ? 0 : image.size;
    header[entry + 2] = 0;
    header[entry + 3] = 0;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.data.length;
  });

  fs.writeFileSync(targetPath, Buffer.concat([header, ...images.map((image) => image.data)]));
}

// ─── PLATFORM FILE ASSOCIATION HELPERS ────────────────────────────────────────

// ── Windows ──────────────────────────────────────────────────────────────────

/**
 * Writes a single Windows registry value using the built-in `reg add` command.
 * All keys go to HKEY_CURRENT_USER — no elevation required.
 */
function regSet(keyPath, valueName, type, data) {
  if (!IS_WIN) return Promise.resolve();

  return new Promise((resolve) => {
    const isDefault = valueName === '(Default)';
    // Build the argument list:
    //   reg add <key> [/ve | /v <name>] /t <type> /d <data> /f
    const args = ['add', keyPath];
    if (isDefault) {
      args.push('/ve');               // default (unnamed) value
    } else {
      args.push('/v', valueName);
    }
    args.push('/t', type, '/d', data, '/f');

    execFile('reg', args, { windowsHide: true }, (err) => {
      if (err) console.warn(`[tceo-reg] ${keyPath}: ${err.message}`);
      resolve();
    });
  });
}

function getTceoFileIconPath() {
  if (app.isPackaged) {
    const packagedIcon = path.join(process.resourcesPath, TCEO_FILE_ICON_RELATIVE);
    if (fs.existsSync(packagedIcon)) return packagedIcon;
  }
  const devIcon = path.join(__dirname, '..', TCEO_FILE_ICON_RELATIVE);
  if (fs.existsSync(devIcon)) return devIcon;
  return TCEO_ICON_ICO;
}

function getBundledAssetPath(relativePath) {
  const appPath = app.getAppPath();
  const appAsset = path.join(appPath, relativePath);
  if (fs.existsSync(appAsset)) return appAsset;
  return path.join(__dirname, '..', relativePath);
}

function resolveAppIconPath() {
  const execDir = path.dirname(process.execPath);
  try {
    const versioned = fs.readdirSync(execDir).find((f) => /^app_icon_.*\.ico$/i.test(f));
    if (versioned) return path.join(execDir, versioned);
  } catch (_) {}

  const candidates = [
    // In packaged app, icon.ico is copied to the root of the app directory (next to ToolCEO.exe)
    path.join(execDir, 'icon.ico'),
    path.join(process.resourcesPath, '..', 'icon.ico'),
    // In dev mode
    path.join(__dirname, '..', 'assets', 'icon.ico'),
    path.join(app.getAppPath(), 'assets', 'icon.ico'),
    path.join(__dirname, '..', 'assets', 'icon.png'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return path.join(__dirname, '..', 'assets', 'icon.ico');
}

function resolveShortcutIconPath() {
  const execDir = path.dirname(process.execPath);
  try {
    const versioned = fs.readdirSync(execDir).find(
      (name) => /^app_icon_.*\.ico$/i.test(name)
    );
    if (versioned) return path.join(execDir, versioned);
  } catch (_) {}
  return process.execPath;
}

function syncWindowsStartMenuShortcut() {
  if (!IS_WIN || !app.isPackaged) return;
  try {
    const appName = app.getName() || path.basename(process.execPath, '.exe');
    const preferredIcon = resolveShortcutIconPath();
    const programsDir = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const installerLnk = path.join(programsDir, appName, `${appName}.lnk`);
    const rootLnk = path.join(programsDir, `${appName}.lnk`);

    // Remove stale Electron.lnk that Windows auto-creates when running dev electron.exe
    const staleElectronLnk = path.join(programsDir, 'Electron.lnk');
    try { if (fs.existsSync(staleElectronLnk)) fs.unlinkSync(staleElectronLnk); } catch (_) {}

    // Only update an existing Start Menu shortcut; do not recreate one if the user opted out.
    if (!fs.existsSync(installerLnk) && !fs.existsSync(rootLnk)) return;

    const targetLnk = fs.existsSync(installerLnk) ? installerLnk : rootLnk;
    if (targetLnk === installerLnk && fs.existsSync(rootLnk)) {
      try { fs.unlinkSync(rootLnk); } catch (_) {}
    }

    const norm = (p) => String(p || '').toLowerCase();
    let needsUpdate = true;
    try {
      const existing = shell.readShortcutLink(targetLnk);
      const existingIcon = existing.icon || '';
      const hasValidIcon = existingIcon && fs.existsSync(existingIcon) && norm(existingIcon) === norm(preferredIcon);
      if (
        norm(existing.target) === norm(process.execPath) &&
        existing.appUserModelId === APP_USER_MODEL_ID &&
        hasValidIcon
      ) {
        needsUpdate = false;
      }
    } catch (_) {}

    if (!needsUpdate) return;

    shell.writeShortcutLink(targetLnk, 'replace', {
      target: process.execPath,
      args: '',
      appUserModelId: APP_USER_MODEL_ID,
      description: `${appName} - All-in-one offline file toolkit`,
      icon: preferredIcon,
      iconIndex: 0,
      workingDirectory: path.dirname(process.execPath),
    });
  } catch (err) {
    console.warn('[main] Could not synchronize Start Menu shortcut:', err.message);
  }
}

function getTceoRasterIconPath() {
  if (fs.existsSync(TCEO_ICON_PNG)) return TCEO_ICON_PNG;
  const generatedPng = getBundledAssetPath(TCEO_FILE_ICON_PNG_RELATIVE);
  if (fs.existsSync(generatedPng)) return generatedPng;
  const sourcePng = getBundledAssetPath(TCEO_ICON_SOURCE_RELATIVE);
  if (fs.existsSync(sourcePng)) return sourcePng;
  return getBundledAssetPath(APP_ICON_PNG_RELATIVE);
}

async function registerWindowsFileAssociation() {
  if (!IS_WIN) return;

  const exePath  = process.execPath;

  // In dev mode the command must be:  "electron.exe" "c:\path\to\ToolCEO" "%1"
  // so Electron loads the project directory as the app, not treating the .tceo file as the app entry point.
  // In a packaged build (app.isPackaged), the executable is self-contained: "ToolCEO.exe" "%1"
  const appArg  = app.isPackaged ? '' : `"${path.join(__dirname, '..')}" `;
  const openCmd = `"${exePath}" ${appArg}"%1"`;

  // ── Check whether association is already up-to-date ──────────────────────
  // Read the existing open command from the registry. If it matches what we
  // would write, skip all reg writes AND the shell-notify broadcast.
  // This prevents SHCNE_ASSOCCHANGED from firing on every startup, which
  // would disrupt Windows Shell operations (e.g. native "Compressed folder"
  // zip) by forcing Explorer to reload its shell namespace.
  const existingCmd = regQuery(
    `HKCU\\Software\\Classes\\${TCEO_PROG_ID}\\shell\\open\\command`,
    '(Default)'
  );
  if (existingCmd === openCmd) {
    // Association is already correct — no writes, no shell broadcast.
    console.log('[tceo-assoc] Windows file association already up-to-date. openCmd:', openCmd);
    return;
  }

  const hkcu     = 'HKCU\\Software\\Classes';

  await Promise.all([
    // Map .tceo → ProgID
    regSet(`${hkcu}\\.tceo`,                                    '(Default)',    'REG_SZ', TCEO_PROG_ID),
    regSet(`${hkcu}\\.tceo`,                                    'Content Type','REG_SZ', TCEO_MIME),
    regSet(`${hkcu}\\.tceo\\OpenWithProgids`,                   TCEO_PROG_ID,   'REG_NONE', ''),

    // ProgID display name
    regSet(`${hkcu}\\${TCEO_PROG_ID}`,                          '(Default)',    'REG_SZ', TCEO_FILE_DESC),

    // Open verb
    regSet(`${hkcu}\\${TCEO_PROG_ID}\\shell\\open`,             '(Default)',    'REG_SZ', 'Open with ToolCEO'),
    regSet(`${hkcu}\\${TCEO_PROG_ID}\\shell\\open\\command`,    '(Default)',    'REG_SZ', openCmd),
  ]);

  // Only notify the shell when the association actually changed (new install
  // or exe path changed). This avoids disrupting Windows Shell operations
  // (e.g. native compressed folder zip) on every subsequent startup.
  try {
    const iconPath = getTceoFileIconPath();
    execFileSync(
      'reg',
      ['add', `HKCU\\Software\\Classes\\${TCEO_PROG_ID}\\DefaultIcon`, '/ve', '/t', 'REG_SZ', '/d', `"${iconPath}",0`, '/f'],
      { stdio: 'ignore', windowsHide: true }
    );
    refreshWindowsShellIcons();
  } catch (err) {
    console.log('Icon registration skipped:', err.message);
  }

  console.log('[tceo-assoc] Windows file association registered. openCmd:', openCmd);
}

function psSingleQuote(value) {
  return String(value).replace(/'/g, "''");
}

/**
 * Read a single Windows registry value using `reg query`.
 * Returns the value string if found, or null if the key/value doesn't exist.
 * Only reads from HKCU — no elevation required.
 * @param {string} keyPath   e.g. 'HKCU\\Software\\Classes\\ToolCEO.VaultFile\\shell\\open\\command'
 * @param {string} valueName '(Default)' or a named value
 * @returns {string | null}
 */
function regQuery(keyPath, valueName) {
  if (!IS_WIN) return null;
  try {
    const isDefault = valueName === '(Default)';
    const args = isDefault
      ? ['query', keyPath, '/ve']
      : ['query', keyPath, '/v', valueName];
    const out = execFileSync('reg', args, { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    // reg query output: "    (Default)    REG_SZ    <value>" or "    <name>    REG_SZ    <value>"
    const match = out.match(/REG_(?:SZ|EXPAND_SZ|NONE)\s+(.+)/);
    return match ? match[1].trimEnd() : null;
  } catch (_) {
    return null;   // key or value does not exist
  }
}

/**
 * Broadcast SHCNE_ASSOCCHANGED so Windows Shell updates its icon/handler cache
 * for the .tceo association.  Also notifies for a specific saved file path when
 * provided (SHCNE_UPDATEITEM).
 *
 * IMPORTANT: Only call this when the association has actually changed (first
 * install or exe path changed).  Calling it on every startup fires
 * SHCNE_ASSOCCHANGED which forces Explorer to reload all shell extensions and
 * can cause "Access denied" errors in concurrently running Shell operations
 * (e.g. Windows' native "Compressed folder" zip feature).
 * The desktop SHCNE_UPDATEDIR broadcast is intentionally omitted here for the
 * same reason — it is not needed for a file-type association change.
 */
function refreshWindowsShellIcons(filePath) {
  if (!IS_WIN) return;

  const fileCall = filePath
    ? `[ShellNotify]::Path(0x00002000, 0x0005, '${psSingleQuote(filePath)}', $null);`
    : '';

  // 0x08000000 = SHCNE_ASSOCCHANGED — tells Explorer that file associations
  // have changed so it refreshes icon/handler caches for .tceo files.
  // We deliberately do NOT broadcast SHCNE_UPDATEDIR on the Desktop here;
  // that would interrupt Shell operations (zipping, renaming, etc.) in progress.
  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ShellNotify {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, EntryPoint = "SHChangeNotify")]
  public static extern void Path(int eventId, uint flags, string item1, string item2);
  [DllImport("shell32.dll", EntryPoint = "SHChangeNotify")]
  public static extern void IdList(int eventId, uint flags, IntPtr item1, IntPtr item2);
}
"@
[ShellNotify]::IdList(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero);
${fileCall}
`;

  execFile(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { windowsHide: true, timeout: 5000 },
    () => {}
  );
}

function notifySavedFile(filePath) {
  if (filePath && path.extname(filePath).toLowerCase() === TCEO_EXT) {
    refreshWindowsShellIcons(filePath);
  }
  return filePath;
}

// ── Linux ─────────────────────────────────────────────────────────────────────

/**
 * Registers the .tceo MIME type and .desktop file in ~/.local/share.
 * No sudo needed — everything goes into the user's XDG data home.
 *
 * Steps:
 *  1. Write ~/.local/share/mime/packages/application-x-tceo.xml
 *  2. Run `update-mime-database ~/.local/share/mime`
 *  3. Copy app icon to ~/.local/share/icons/hicolor/256x256/apps/toolceo.png
 *  4. Write ~/.local/share/applications/toolceo.desktop
 *  5. Run `xdg-mime default toolceo.desktop application/x-tceo`
 *  6. Run `update-desktop-database ~/.local/share/applications`
 */
async function registerLinuxFileAssociation() {
  if (!IS_LINUX) return;

  const exePath   = process.execPath;

  // Icon: prefer generated PNG, fall back to source PNG
  const iconSrc   = getTceoRasterIconPath();

  try {
    const sharp = require('sharp');
    fs.mkdirSync(LINUX_MIME_ICON_DIR, { recursive: true });
    fs.mkdirSync(path.dirname(LINUX_ICON_DEST), { recursive: true });
    await sharp(iconSrc)
      .resize(256, 256)
      .png()
      .toFile(LINUX_MIME_ICON_DEST);
    await sharp(iconSrc)
      .resize(256, 256)
      .png()
      .toFile(LINUX_ICON_DEST);
  } catch (err) {
    try {
      const image = nativeImage.createFromPath(iconSrc).resize({ width: 256, height: 256 });
      if (image.isEmpty()) throw new Error('PNG could not be decoded');
      fs.mkdirSync(LINUX_MIME_ICON_DIR, { recursive: true });
      fs.mkdirSync(path.dirname(LINUX_ICON_DEST), { recursive: true });
      fs.writeFileSync(LINUX_MIME_ICON_DEST, image.toPNG());
      fs.writeFileSync(LINUX_ICON_DEST, image.toPNG());
    } catch (fallbackErr) {
      console.log('Icon registration skipped:', fallbackErr.message || err.message);
    }
  }

  // ── 1. MIME type XML ─────────────────────────────────────────────────────
  const mimeXml = `<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="${TCEO_MIME}">
    <comment>${TCEO_FILE_DESC}</comment>
    <icon name="application-x-tceo"/>
    <glob pattern="*${TCEO_EXT}"/>
    <magic priority="80">
      <match type="string" offset="0" value="TCEO"/>
    </magic>
  </mime-type>
</mime-info>`;

  ensureDir(LINUX_MIME_DIR);
  fs.writeFileSync(LINUX_MIME_FILE, mimeXml, 'utf8');

  // ── 2. Update MIME database ──────────────────────────────────────────────
  await runCmd('update-mime-database', [path.join(XDG_DATA_HOME, 'mime')]);

  // ── 3. Install icon ──────────────────────────────────────────────────────
  ensureDir(path.dirname(LINUX_ICON_DEST));

  // ── 4. .desktop file ────────────────────────────────────────────────────
  const desktop = [
    '[Desktop Entry]',
    'Version=1.0',
    'Type=Application',
    `Name=ToolCEO`,
    `Comment=${TCEO_FILE_DESC} — open with ToolCEO`,
    `Exec="${exePath}" %f`,
    `Icon=toolceo`,
    `MimeType=${TCEO_MIME};`,
    `Categories=Office;Utility;`,
    'NoDisplay=false',
    `StartupNotify=true`,
  ].join('\n') + '\n';

  ensureDir(LINUX_APPS_DIR);
  fs.writeFileSync(LINUX_DESKTOP, desktop, 'utf8');

  // ── 5. Set as default handler ────────────────────────────────────────────
  await runCmd('xdg-mime', ['default', 'toolceo.desktop', TCEO_MIME]);

  // ── 6. Refresh applications index ────────────────────────────────────────
  await runCmd('update-desktop-database', [LINUX_APPS_DIR]);

  try {
    execFileSync('update-icon-caches', [path.join(XDG_DATA_HOME, 'icons', 'hicolor')], { stdio: 'ignore' });
  } catch (err) {
    console.log('Icon registration skipped:', err.message);
  }

  console.log('[tceo-assoc] Linux file association registered.');
}

// ── macOS ─────────────────────────────────────────────────────────────────────
// For packaged builds, electron-builder handles Info.plist via the `build`
// section in package.json (CFBundleDocumentTypes).
// In development mode, file open events are delivered via app.on('open-file')
// once the user manually associates .tceo with the app using "Get Info" in Finder
// or the `duti` CLI tool.

async function registerMacosFileAssociation() {
  if (!IS_MAC) return;

  // In dev mode: use `duti` if available to set the default handler.
  // `duti` is a lightweight open-source CLI: https://github.com/moretension/duti
  // Install via: brew install duti
  const bundleId = app.isPackaged
    ? (app.applicationId || 'com.toolceo.app')  // set in electron-builder config
    : 'com.github.electron';                      // Electron dev bundle ID

  await runCmd('duti', ['-s', bundleId, TCEO_MIME, 'all'])
    .catch(() => {
      // duti not installed — log hint and continue
      console.info(
        '[tceo-assoc] macOS: `duti` not found. To register .tceo manually, run:\n' +
        `  duti -s ${bundleId} ${TCEO_MIME} all\n` +
        '  (install with: brew install duti)'
      );
    });
}

// ─── UTILITY ──────────────────────────────────────────────────────────────────

/** Creates a directory and all its parents if they don't exist. */
function ensureDir(dirPath) {
  try { fs.mkdirSync(dirPath, { recursive: true }); } catch (_) {}
}

/**
 * Runs an external command and resolves when it exits.
 * Rejects if the command cannot be found (ENOENT).
 */
function runCmd(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 10_000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        if (err.code === 'ENOENT') {
          reject(err);   // command not found — let caller decide
        } else {
          console.warn(`[tceo-assoc] ${cmd} exited with error:`, err.message);
          resolve();     // non-fatal
        }
      } else {
        resolve();
      }
    });
  });
}

// ─── PLATFORM DISPATCH ────────────────────────────────────────────────────────

/**
 * Registers .tceo file association for the current OS.
 * Fire-and-forget — failures are logged but never crash the app.
 */
async function registerWindowsPdfContextMenu() {
  if (!IS_WIN) return;
  const exePath = process.execPath;
  const appArg = app.isPackaged ? '' : `"${path.join(__dirname, '..')}" `;
  const iconPath = resolveAppIconPath();
  const runReg = (args) => new Promise((resolve) => {
    execFile('reg', args, { windowsHide: true }, () => resolve());
  });
  const quickConvertExts = [
    '.pdf', '.ppt', '.pptx', '.doc', '.docx',
    '.png', '.jpg', '.jpeg', '.svg', '.webp',
    '.mp3', '.wav', '.flac', '.aac', '.ogg', '.wma', '.m4a', '.opus',
  ];
  for (const ext of quickConvertExts) {
    const baseKey = `HKCU\\Software\\Classes\\SystemFileAssociations\\${ext}\\shell\\ToolCEOConvert`;
    const cmdKey = `${baseKey}\\command`;
    await runReg(['add', baseKey, '/ve', '/d', 'Convert with ToolCEO', '/f']);
    await runReg(['add', baseKey, '/v', 'Position', '/t', 'REG_SZ', '/d', 'Top', '/f']);
    await runReg(['add', baseKey, '/v', 'MultiSelectModel', '/t', 'REG_SZ', '/d', 'Player', '/f']);
    if (fs.existsSync(iconPath)) {
      await runReg(['add', baseKey, '/v', 'Icon', '/t', 'REG_SZ', '/d', `${iconPath},0`, '/f']);
    }
    await runReg(['add', cmdKey, '/ve', '/d', `"${exePath}" ${appArg}--quick-convert "%1"`, '/f']);
  }
}

async function registerFileAssociation() {
  try {
    if (IS_WIN) {
      await registerWindowsFileAssociation();
      await registerWindowsPdfContextMenu();
    }
    if (IS_LINUX) await registerLinuxFileAssociation();
    if (IS_MAC)   await registerMacosFileAssociation();
  } catch (err) {
    console.warn('[tceo-assoc] File association registration failed:', err.message);
  }
}

// ─── BACKEND ──────────────────────────────────────────────────────────────────

const BACKEND_PORT = process.env.TOOLCEO_PORT ? parseInt(process.env.TOOLCEO_PORT, 10) : 8765;
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
let _backendStartPromise = null;

function _isBackendProcessAlive() {
  return Boolean(backendProcess && !backendProcess.killed && backendProcess.exitCode === null);
}

async function stopIncompatibleWindowsBackend() {
  if (!IS_WIN) return false;

  const execFileAsync = (cmd, args) => new Promise((resolve) => {
    execFile(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 4000 }, (err, stdout) => {
      resolve(err ? '' : (stdout || ''));
    });
  });

  try {
    const netstat = await execFileAsync('netstat', ['-ano', '-p', 'tcp']);
    const listeningPids = new Set();

    for (const line of netstat.split(/\r?\n/)) {
      const match = line.trim().match(/^TCP\s+(\S+)\s+\S+\s+LISTENING\s+(\d+)$/i);
      if (!match) continue;
      const localAddress = match[1];
      if (localAddress.endsWith(`:${BACKEND_PORT}`)) listeningPids.add(match[2]);
    }

    for (const pid of listeningPids) {
      const task = await execFileAsync('tasklist', ['/fi', `PID eq ${pid}`, '/fo', 'csv', '/nh']);
      if (!/"main_backend\.exe"/i.test(task)) continue;

      console.warn(`[backend] Replacing incompatible ToolCEO backend on port ${BACKEND_PORT} (pid ${pid}).`);
      await execFileAsync('taskkill', ['/pid', pid, '/f', '/t']);
      return true;
    }
  } catch (err) {
    console.warn('[backend] Could not inspect an incompatible backend:', err.message);
  }

  return false;
}

function startBackend() {
  // ── Manual backend override ───────────────────────────────────────────────
  // Set TOOLCEO_MANUAL_BACKEND=1 to skip auto-spawn (e.g. you started uvicorn manually).
  if (process.env.TOOLCEO_MANUAL_BACKEND === '1') {
    console.log(`[backend] TOOLCEO_MANUAL_BACKEND=1 set — skipping auto-spawn, assuming backend on ${BACKEND_URL}`);
    return Promise.resolve(true);
  }

  if (_isBackendProcessAlive()) {
    return Promise.resolve(true);
  }

  if (_backendStartPromise) {
    return _backendStartPromise;
  }

  // ── Check if backend already running on port BACKEND_PORT ───────────────────
  // Avoids spawning a duplicate process if the user started backend manually.
  const http = require('http');
  const checkAlreadyRunning = () => new Promise((resolve) => {
    const req = http.get(`${BACKEND_URL}/health`, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        resolve(false);
        return;
      }
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          resolve(Boolean(json && json.status === 'ok' && json.mobile_transfer_api === true));
        } catch (_) {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.setTimeout(500, () => { req.destroy(); resolve(false); });
  });

  _backendStartPromise = checkAlreadyRunning()
    .then(async (alreadyUp) => {
      if (alreadyUp) {
        console.log(`[backend] Backend already running on port ${BACKEND_PORT} — skipping spawn.`);
        startPhoneTransferHost();
        return true;
      }
      const replaced = await stopIncompatibleWindowsBackend();
      if (replaced) {
        // Give Windows a moment to release the old listener before binding the
        // same port with the current packaged backend.
        return new Promise((resolve) => {
          setTimeout(() => {
            _spawnBackend();
            resolve(true);
          }, 150);
        });
      }
      _spawnBackend();
      return true;
    })
    .finally(() => {
      _backendStartPromise = null;
    });

  return _backendStartPromise;
}

function _spawnBackend() {
  const onedirExePath = path.join(
    process.resourcesPath,
    'engines', 'python', 'main_backend', 'main_backend.exe'
  );
  const onefileExePath = path.join(
    process.resourcesPath,
    'engines', 'python', 'main_backend.exe'
  );
  const backendExePath = fs.existsSync(onedirExePath) ? onedirExePath : onefileExePath;

  const userEnginesDir = _getUserEnginesDir();
  const enginesDir = app.isPackaged
    ? path.join(process.resourcesPath, 'engines')
    : path.join(__dirname, '..', 'engines');

  const env = {
    ...process.env,
    TOOLCEO_HOST: '127.0.0.1',
    TOOLCEO_PORT: String(BACKEND_PORT),
    TOOLCEO_MOBILE_PORT: String(PHONE_TRANSFER_PORT),
    TOOLCEO_ENGINES_PATH: enginesDir,
    TOOLCEO_USER_ENGINES_PATH: userEnginesDir,
  };

  if (app.isPackaged && fs.existsSync(backendExePath)) {
    console.log('[backend] Launching packaged backend from:', backendExePath);
    console.log('[backend] Bundled engines dir:', enginesDir);
    console.log('[backend] User engines dir:', userEnginesDir);

    // Pre-authorize firewall rule once per userData instead of spawning netsh on every launch
    if (IS_WIN) {
      try {
        const fwFlag = path.join(app.getPath('userData'), 'firewall_rule_added.flag');
        if (!fs.existsSync(fwFlag)) {
          execFile('netsh', [
            'advfirewall', 'firewall', 'add', 'rule',
            'name=ToolCEO Backend',
            'dir=in',
            'action=allow',
            `program=${backendExePath}`,
            'profile=any',
            'enable=yes'
          ], { windowsHide: true }, (err) => {
            if (!err) {
              try { fs.writeFileSync(fwFlag, backendExePath, 'utf8'); } catch (_) {}
            }
          });
        }
      } catch (_) {}
    }

    backendProcess = spawn(backendExePath, ['--port', String(BACKEND_PORT)], {
      detached: false,
      stdio: 'ignore',
      windowsHide: true,
      env,
    });
  } else {
    // Development mode — use python.exe because Windows Firewall has an active
    // 'Allow' rule for python.exe on Public networks (pythonw.exe has an explicit
    // 'Block' rule in Windows Defender on Public Wi-Fi profiles).
    // windowsHide: true guarantees no terminal window is ever visible.
    const venvPython  = path.join(__dirname, '..', 'backend', 'venv', 'Scripts', 'python.exe');
    const venvPythonW = path.join(__dirname, '..', 'backend', 'venv', 'Scripts', 'pythonw.exe');
    let pythonCmd;
    if (IS_WIN && fs.existsSync(venvPython)) {
      pythonCmd = venvPython;
    } else if (fs.existsSync(venvPythonW)) {
      pythonCmd = venvPythonW;
    } else {
      pythonCmd = IS_WIN ? 'python.exe' : 'python3';
    }
    const backendDir = path.join(__dirname, '..', 'backend');

    console.log('[backend] Launching dev backend on port', BACKEND_PORT, 'with:', pythonCmd);
    console.log('[backend] User engines dir:', userEnginesDir);
    backendProcess = spawn(
      pythonCmd,
      ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(BACKEND_PORT)],
      { cwd: backendDir, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env }
    );

    backendProcess.stdout?.on('data', (d) => {
      console.log('[backend]', d.toString().trim());
    });
    backendProcess.stderr?.on('data', (d) => {
      console.error('[backend:err]', d.toString().trim());
    });
  }

  const spawned = backendProcess;
  spawned.on('error', (err) => {
    console.error('[backend] Backend failed to start:', err.message);
    if (backendProcess === spawned) backendProcess = null;
  });

  spawned.on('exit', (code) => {
    console.log('[backend] Backend exited with code:', code);
    if (backendProcess === spawned) backendProcess = null;
    stopPhoneTransferHost();
  });
  waitForBackend(`${BACKEND_URL}/health`, 60, 500, startPhoneTransferHost);
}

const PHONE_TRANSFER_PORT = 8766;
function _phoneTransferPaths() {
  const dir = path.join(app.getPath('userData'), 'features', 'phone-transfer');
  return { dir, state: path.join(dir, 'install-state.json'), host: path.join(dir, 'PhoneTransferHost.exe'), helper: path.join(dir, 'ToolCEO Phone Transfer Setup.exe') };
}

function _getPhoneTransferNetworkInterfaces() {
  const excluded = /vethernet|virtualbox|vmware|hyper-v|wsl|docker|hamachi|tailscale|loopback|vpn|wireguard|wintun|tap|tun|zerotier|proton|nord|express|cisco|forti|openvpn|globalprotect|pangp|palo|zscaler|checkpoint|pulse/i;
  const candidates = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    if (excluded.test(name)) continue;
    for (const iface of addresses || []) {
      if ((iface.family !== 'IPv4' && iface.family !== 4) || iface.internal
          || iface.address.startsWith('169.254.')) continue;
      const priority = /wi-?fi|wireless|wlan/i.test(name) ? 0
        : /ethernet|\beth\b|local area|usb/i.test(name) ? 1 : 2;
      candidates.push({ name, address: iface.address, priority });
    }
  }
  const seen = new Set();
  return candidates
    .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))
    .filter((candidate) => !seen.has(candidate.address) && seen.add(candidate.address))
    .map(({ name, address }) => ({ name, address }));
}

function _phoneTransferArchivePath() {
  return path.join(app.getPath('userData'), 'features', 'downloads', PHONE_TRANSFER_ARCHIVE_NAME);
}

function _validatePhoneTransferArchive(archivePath) {
  if (!IS_WIN || process.arch !== 'x64') throw new Error('Phone Transfer is available for Windows x64 only.');
  const packageHash = crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');
  if (packageHash !== PHONE_TRANSFER_ARCHIVE_SHA256) throw new Error('The downloaded feature package failed its SHA-256 integrity check.');
  const archive = new AdmZip(archivePath);
  const manifestEntry = archive.getEntry('feature.json');
  if (!manifestEntry) throw new Error('The feature package has no manifest.');
  const manifest = JSON.parse(manifestEntry.getData().toString('utf8'));
  const compatibleVersions = new Set([app.getVersion(), '2.0.2']);
  if (manifest.featureId !== 'phone-transfer' || manifest.featureVersion !== '2.0.2'
      || !Array.isArray(manifest.appCompatibility)
      || !manifest.appCompatibility.some((version) => compatibleVersions.has(version))
      || manifest.architecture !== 'x64') {
    throw new Error('This Phone Transfer package is not compatible with this ToolCEO version.');
  }
  if (!manifest.files || typeof manifest.files !== 'object') throw new Error('The feature package manifest is invalid.');

  const required = [
    'PhoneTransferHost.exe', 'ToolCEO Phone Transfer Setup.exe', 'README.md',
    'frontend/mobile/mobile_upload.css', 'frontend/mobile/mobile_upload.js', 'assets/icon.png',
  ];
  const normalizedEntries = new Map(archive.getEntries().filter((entry) => !entry.isDirectory)
    .map((entry) => [entry.entryName.replace(/\\/g, '/'), entry]));
  for (const name of required) {
    if (!Object.prototype.hasOwnProperty.call(manifest.files, name)) throw new Error(`The package manifest is missing ${name}.`);
  }

  for (const [name, expectedHash] of Object.entries(manifest.files)) {
    const normalized = name.replace(/\\/g, '/');
    if (!normalized || normalized.startsWith('/') || normalized.split('/').includes('..')) {
      throw new Error('The feature package contains an unsafe file path.');
    }
    const entry = normalizedEntries.get(normalized);
    if (!entry) throw new Error(`The feature package is missing ${normalized}.`);
    const actualHash = crypto.createHash('sha256').update(entry.getData()).digest('hex');
    if (actualHash !== String(expectedHash).toLowerCase()) throw new Error(`Package integrity check failed for ${normalized}.`);
  }
  return { archive, manifest, entries: normalizedEntries };
}

function getPhoneTransferFeatureStatus() {
  let downloaded = false;
  try {
    const archivePath = _phoneTransferArchivePath();
    if (fs.existsSync(archivePath) && fs.statSync(archivePath).size > 0) downloaded = true;
  } catch (_) {}
  return {
    featureVersion: '2.0.2',
    installed: isPhoneTransferInstalled(),
    downloaded,
    downloading: Boolean(phoneTransferDownload),
    progress: phoneTransferDownload?.progress || null,
  };
}

async function downloadPhoneTransferFeature() {
  if (phoneTransferDownload) return { ok: false, reason: 'busy' };
  if (_activeDownload || _activeInstall) return { ok: false, reason: 'busy' };
  if (!net.isOnline() || !(await _checkInternetConnection(PHONE_TRANSFER_DOWNLOAD_URL))) {
    return { ok: false, reason: 'offline', error: 'No internet connection.' };
  }

  const archivePath = _phoneTransferArchivePath();
  const tempPath = `${archivePath}.part`;
  fs.mkdirSync(path.dirname(archivePath), { recursive: true });
  try {
    if (fs.existsSync(archivePath)) {
      try {
        _validatePhoneTransferArchive(archivePath);
        return { ok: true, alreadyDownloaded: true };
      } catch (_) { await _safeUnlink(archivePath); }
    }
  } catch (_) {}

  const task = { req: null, res: null, output: null, cancelled: false, progress: { received: 0, total: 0, percent: 0 } };
  phoneTransferDownload = task;
  try {
    const { res, req } = await _httpsGetFollow(PHONE_TRANSFER_DOWNLOAD_URL, { 'User-Agent': `ToolCEO/${app.getVersion()}` });
    task.req = req;
    task.res = res;
    if (task.cancelled) throw new Error('Download cancelled.');
    if (res.statusCode < 200 || res.statusCode >= 300) {
      res.resume();
      throw new Error(`GitHub returned HTTP ${res.statusCode}.`);
    }
    task.progress.total = parseInt(res.headers['content-length'] || '0', 10) || 0;
    const output = fs.createWriteStream(tempPath);
    task.output = output;
    res.on('data', (chunk) => {
      task.progress.received += chunk.length;
      task.progress.percent = task.progress.total
        ? Math.min(100, Math.floor(task.progress.received / task.progress.total * 100)) : 0;
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('phone-transfer:download-progress', { ...task.progress });
    });
    await new Promise((resolve, reject) => {
      res.once('error', reject);
      output.once('error', reject);
      output.once('finish', resolve);
      res.pipe(output);
    });
    if (task.cancelled) throw new Error('Download cancelled.');
    _validatePhoneTransferArchive(tempPath);
    await fs.promises.rename(tempPath, archivePath);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('phone-transfer:download-progress', { ...task.progress, percent: 100, complete: true });
    return { ok: true };
  } catch (err) {
    await _safeUnlink(tempPath);
    return { ok: false, reason: task.cancelled ? 'cancelled' : 'failed', error: err.message };
  } finally {
    phoneTransferDownload = null;
  }
}

async function installPhoneTransferFeature() {
  try {
  if (!fs.existsSync(_phoneTransferArchivePath())) return { ok: false, error: 'Download the Phone Transfer feature first.' };
  let validated;
  try { validated = _validatePhoneTransferArchive(_phoneTransferArchivePath()); }
  catch (err) { return { ok: false, error: err.message }; }

  const files = _phoneTransferPaths();
  fs.mkdirSync(files.dir, { recursive: true });
  for (const name of Object.keys(validated.manifest.files)) {
    const normalized = name.replace(/\\/g, '/');
    const destination = path.resolve(files.dir, normalized);
    if (!destination.startsWith(files.dir + path.sep)) return { ok: false, error: 'The package contains an unsafe destination path.' };
    const entry = validated.entries.get(normalized);
    if (!entry) return { ok: false, error: `The package is missing ${normalized}.` };
    const expectedHash = String(validated.manifest.files[name]).toLowerCase();
    try {
      if (fs.existsSync(destination)) {
        const existingHash = crypto.createHash('sha256').update(fs.readFileSync(destination)).digest('hex');
        if (existingHash === expectedHash) continue;
        if (path.resolve(destination) === path.resolve(files.host)) stopPhoneTransferHostForReplacement();
      }
    } catch (err) {
      if (err.code !== 'EBUSY' && err.code !== 'EPERM' && err.code !== 'EACCES') throw err;
      if (path.resolve(destination) === path.resolve(files.host)) stopPhoneTransferHostForReplacement();
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    try {
      fs.writeFileSync(destination, entry.getData());
    } catch (err) {
      if (path.resolve(destination) === path.resolve(files.host) && ['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) {
        stopPhoneTransferHostForReplacement();
        await new Promise((resolve) => setTimeout(resolve, 200));
        try { fs.writeFileSync(destination, entry.getData()); }
        catch (_) { return { ok: false, error: 'The Phone Transfer gateway is still in use. Close ToolCEO completely, then reopen it and retry the installation.' }; }
      } else {
        throw err;
      }
    }
  }
  fs.writeFileSync(path.join(files.dir, 'feature.json'), validated.archive.getEntry('feature.json').getData());
  return runElevatedPhoneTransferHelper('install');
  } catch (err) {
    return { ok: false, error: err.message || 'Phone Transfer installation failed.' };
  }
}

function isPhoneTransferInstalled() {
  if (!IS_WIN) return false;
  try {
    const files = _phoneTransferPaths();
    const state = JSON.parse(fs.readFileSync(files.state, 'utf8'));
    return state.featureId === 'phone-transfer' && state.featureVersion === '2.0.2'
      && state.installed === true && state.firewallConfigured === true
      && path.resolve(state.host || '') === path.resolve(files.host) && fs.existsSync(files.host);
  } catch (_) { return false; }
}

function startPhoneTransferHost() {
  if (phoneTransferProcess || !isPhoneTransferInstalled()) return;
  stopPhoneTransferHostForReplacement();
  const files = _phoneTransferPaths();
  phoneTransferProcess = spawn(files.host, ['--port', String(PHONE_TRANSFER_PORT), '--core-port', String(BACKEND_PORT)], {
    stdio: 'ignore', windowsHide: true,
  });
  phoneTransferProcess.on('error', (err) => console.error('[phone-transfer] Gateway failed to start:', err.message));
  phoneTransferProcess.on('exit', () => { phoneTransferProcess = null; });
}

async function ensurePhoneTransferGateway(sessionId) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(sessionId || ''))) {
    return { ok: false, error: 'Phone Transfer session is invalid.' };
  }
  if (!isPhoneTransferInstalled()) return { ok: false, error: 'Phone Transfer is not installed or its firewall approval is missing.' };
  if (!phoneTransferProcess || phoneTransferProcess.killed) startPhoneTransferHost();
  const target = `http://127.0.0.1:${PHONE_TRANSFER_PORT}/mobile-upload?session=${encodeURIComponent(sessionId)}`;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const ready = await new Promise((resolve) => {
      const req = http.get(target, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.setTimeout(750, () => { req.destroy(); resolve(false); });
      req.on('error', () => resolve(false));
    });
    if (ready) return { ok: true };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { ok: false, error: 'The Phone Transfer gateway did not start. Close and reopen ToolCEO, then try again.' };
}

function stopPhoneTransferHost() {
  if (!phoneTransferProcess || phoneTransferProcess.killed) return;
  try {
    if (IS_WIN && phoneTransferProcess.pid) execFileSync('taskkill', ['/pid', String(phoneTransferProcess.pid), '/f', '/t'], { stdio: 'ignore', windowsHide: true });
    else phoneTransferProcess.kill('SIGTERM');
  } catch (_) {}
  phoneTransferProcess = null;
}

function stopPhoneTransferHostForReplacement() {
  stopPhoneTransferHost();
  if (!IS_WIN) return;
  const target = _phoneTransferPaths().host.replace(/'/g, "''");
  const script = "$target = '" + target + "'; Get-Process -Name 'PhoneTransferHost' -ErrorAction SilentlyContinue | Where-Object { $_.Path -and [System.IO.Path]::GetFullPath($_.Path) -ieq $target } | Stop-Process -Force -ErrorAction SilentlyContinue";
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { stdio: 'ignore', windowsHide: true });
  } catch (_) {}
}

function runElevatedPhoneTransferHelper(action = 'install') {
  if (!IS_WIN) return Promise.resolve({ ok: false, error: 'Phone Transfer firewall setup is available on Windows only.' });
  const helper = _phoneTransferPaths().helper;
  if (!fs.existsSync(helper)) return Promise.resolve({ ok: false, error: 'Install the Phone Transfer feature package first.' });
  const escaped = helper.replace(/'/g, "''");
  // Use -WindowStyle Hidden to prevent PowerShell window from showing
  const command = `$ErrorActionPreference = 'Stop'; try { $p = Start-Process -FilePath '${escaped}' -ArgumentList '${action}' -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode } catch { exit 1 }`;
  return new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', command], { windowsHide: true }, (err) => {
    if (err) {
      if (action === 'install' && isPhoneTransferInstalled()) startPhoneTransferHost();
      return resolve({
        ok: false,
        error: action === 'install'
          ? 'Windows permission was canceled or not granted. Click Install Feature whenever you want to try again.'
          : 'Windows permission was canceled or not granted, so Phone Transfer was not removed.',
      });
    }
    const files = _phoneTransferPaths();
    try {
      if (action === 'install') {
        fs.mkdirSync(files.dir, { recursive: true });
        fs.writeFileSync(files.state, JSON.stringify({
          featureId: 'phone-transfer', featureVersion: '2.0.2', installed: true,
          firewallConfigured: true, port: PHONE_TRANSFER_PORT,
          profiles: ['private', 'public'], host: files.host, updatedAtUtc: new Date().toISOString(),
        }, null, 2));
        startPhoneTransferHost();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('phone-transfer:installed-state-changed', true);
      } else {
        stopPhoneTransferHost();
        try { fs.unlinkSync(files.state); } catch (_) {}
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('phone-transfer:installed-state-changed', false);
      }
      resolve({ ok: true });
    } catch (stateError) { resolve({ ok: false, error: stateError.message }); }
  }));
}

function stopBackend() {
  stopPhoneTransferHost();
  if (backendProcess && !backendProcess.killed) {
    try {
      if (IS_WIN && backendProcess.pid) {
        execFileSync('taskkill', ['/pid', String(backendProcess.pid), '/f', '/t'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      } else {
        backendProcess.kill('SIGTERM');
      }
    } catch (_) {}
    backendProcess = null;
  }
}

function waitForBackend(url, retries, delay, callback) {
  const http = require('http');
  http.get(url, () => callback()).on('error', () => {
    if (retries <= 0) { callback(); return; }
    setTimeout(() => waitForBackend(url, retries - 1, delay, callback), delay);
  });
}

// ─── WINDOW CREATION ──────────────────────────────────────────────────────────

function computeInitialWindowBounds() {
  // Get the display under the mouse cursor
  const cursorPoint = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursorPoint);
  const { workArea } = display;

  // Define minimum dimensions (clamped so small or high-DPI screens never overflow)
  const minWidth = Math.min(1000, workArea.width);
  const minHeight = Math.min(650, workArea.height);

  // Compute size as proportion of work area (scales to any screen size)
  // Leaves clean dynamic margins on top, left, right, and bottom
  let width = Math.round(workArea.width * 0.78);
  let height = Math.round(workArea.height * 0.94);

  // Cap width at height * 1.51 to maintain aspect ratio on ultrawide screens
  const maxWidthForHeight = Math.round(height * 1.51);
  if (width > maxWidthForHeight) {
    width = maxWidthForHeight;
  }

  // Ensure we don't go below minimum size
  width = Math.max(minWidth, width);
  height = Math.max(minHeight, height);

  // Ensure we don't exceed work area
  width = Math.min(width, workArea.width);
  height = Math.min(height, workArea.height);

  // Dynamic proportional top/left insets (clamped so small screens stay centered and never clip)
  const maxOffsetX = Math.max(0, Math.round((workArea.width - width) / 2));
  const maxOffsetY = Math.max(0, Math.round((workArea.height - height) / 2));
  const x = workArea.x + Math.min(Math.round(workArea.width * 0.025), maxOffsetX);
  const y = workArea.y + Math.min(Math.round(workArea.height * 0.025), maxOffsetY);

  return { x, y, width, height, minWidth, minHeight };
}

function resolveAppIconPngPath() {
  const candidates = [
    path.join(__dirname, '..', 'assets', 'icon.png'),
    path.join(app.getAppPath(), 'assets', 'icon.png'),
    path.join(__dirname, '..', 'frontend', 'assets', 'icon.png'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return resolveAppIconPath();
}
function createWindow() {
  _exitConfirmed = false; // a fresh window starts unconfirmed
  const appIconPath = resolveAppIconPath();
  const appIconPngPath = resolveAppIconPngPath();
  const pngImage = nativeImage.createFromPath(appIconPngPath);
  const iconImage = !pngImage.isEmpty() ? pngImage : nativeImage.createFromPath(appIconPath);
  const bounds = computeInitialWindowBounds();

  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: bounds.minWidth,
    minHeight: bounds.minHeight,
    icon: !iconImage.isEmpty() ? iconImage : appIconPath,
    show: false,
    backgroundColor: '#0A1F1C',
    frame: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0a1a18',
      symbolColor: '#8FAAA6',
      height: 32,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Paint while hidden so ready-to-show fires immediately without waiting for all modules
      paintWhenInitiallyHidden: true,
    },
  });

  if (!iconImage.isEmpty()) {
    try {
      mainWindow.setIcon(iconImage);
    } catch (_) {
      if (fs.existsSync(appIconPath)) mainWindow.setIcon(appIconPath);
    }
  } else if (fs.existsSync(appIconPath)) {
    try {
      mainWindow.setIcon(appIconPath);
    } catch (_) {}
  }

  if (IS_WIN) {
    try {
      mainWindow.setAppDetails({
        appId: 'com.nythris.toolceo',
        appIconPath: appIconPath,
        appIconIndex: 0,
        relaunchDisplayName: 'ToolCEO',
      });
    } catch (_) {}
  }

  mainWindow.loadFile(path.join(__dirname, '..', 'frontend', 'index.html'));

  // Open external links securely in the user's default web browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('mailto:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (!app.isPackaged) {
    mainWindow.webContents.session.clearCache();
  }

  const revealMainWindow = () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  };

  mainWindow.once('ready-to-show', revealMainWindow);

  mainWindow.webContents.once('did-finish-load', () => {
    revealMainWindow();

    // A .tceo file was queued before the window was ready — send it now.
    if (_pendingVaultFile) {
      // Small delay to let the renderer finish its DOMContentLoaded bootstrap
      setTimeout(() => sendVaultFileOpen(_pendingVaultFile), 600);
    }

    // Silently check for app updates shortly after startup without blocking boot
    setTimeout(() => { _runSilentUpdateCheck(); }, 3500);
  });

  // A real close must confirm exit (if needed) and end any active phone transfer before Electron exits.
  mainWindow.on('close', (e) => {
    // After an explicit confirm, or once the renderer is gone, let it close.
    if (_allowWindowClose || !mainWindow || mainWindow.isDestroyed()) return;

    if (_exitConfirmed) {
      e.preventDefault();
      if (_closeHandshakePending) return;
      _closeHandshakePending = true;
      const finishClose = () => {
        if (_allowWindowClose) return;
        _allowWindowClose = true;
        _closeHandshakePending = false;
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
      };
      ipcMain.once('app-close-session-complete', finishClose);
      try { mainWindow.webContents.send('app-closing'); } catch (_) {}
      setTimeout(() => {
        ipcMain.removeListener('app-close-session-complete', finishClose);
        finishClose();
      }, 900);
      return;
    }

    // If renderer is still loading, allow immediate close.
    if (mainWindow.webContents.isLoading()) return;

    // If exit is not yet confirmed, route to the renderer's exit-confirmation overlay.
    if (!_exitConfirmed) {
      e.preventDefault();
      try {
        const minimized = mainWindow.isMinimized() || !mainWindow.isVisible();
        mainWindow.webContents.send('exit-confirm:request', { minimized });
      } catch (_) {}
      return;
    }

    // Exit is confirmed — run phone-transfer session cleanup handshake before closing.
    e.preventDefault();
    if (_closeHandshakePending) return;
    _closeHandshakePending = true;

    const finishClose = () => {
      if (_allowWindowClose) return;
      _allowWindowClose = true;
      _closeHandshakePending = false;
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
    };

    ipcMain.once('app-close-session-complete', finishClose);
    if (mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('app-closing');
    }

    setTimeout(() => {
      ipcMain.removeListener('app-close-session-complete', finishClose);
      finishClose();
    }, 900);
  });

  const dismissDesktopOverlays = () => {
    if (notifyBannerWindow && !notifyBannerWindow.isDestroyed()) {
      notifyBannerWindow.close();
    }
    dismissDesktopExitConfirm();
  };

  mainWindow.on('restore', dismissDesktopOverlays);
  mainWindow.on('show', dismissDesktopOverlays);

  mainWindow.on('closed', () => {
    mainWindow = null;
    _allowWindowClose = false;
    _closeHandshakePending = false;
    dismissDesktopOverlays();
  });
}

function stopLongScreenshotScrollHelper() {
  longScreenshotScrollReadyPromise = null;
  if (longScreenshotScrollProc) {
    try { longScreenshotScrollProc.stdin.end(); } catch (_) {}
    try { longScreenshotScrollProc.kill(); } catch (_) {}
    longScreenshotScrollProc = null;
  }
}

function ensureLongScreenshotScrollHelper() {
  if (!IS_WIN) return Promise.resolve(false);
  if (longScreenshotScrollReadyPromise && longScreenshotScrollProc && !longScreenshotScrollProc.killed) {
    return longScreenshotScrollReadyPromise;
  }

  longScreenshotScrollReadyPromise = new Promise((resolve) => {
    const psScript = [
      'Add-Type -TypeDefinition @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'using System.Threading;',
      'public static class WinScrollHelper {',
      '  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }',
      '  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();',
      '  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);',
      '  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);',
      '  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);',
      '  public static void InitDpi() {',
      '    try { SetProcessDPIAware(); } catch {}',
      '  }',
      '  public static void WheelAt(int x, int y, int totalDelta, int steps, int delayMs) {',
      '    POINT orig;',
      '    GetCursorPos(out orig);',
      '    SetCursorPos(x, y);',
      '    Thread.Sleep(25);',
      '    int perStep = totalDelta / Math.Max(1, steps);',
      '    for (int i = 0; i < steps; i++) {',
      '      mouse_event(0x0800, 0, 0, perStep, UIntPtr.Zero);',
      '      if (delayMs > 0 && i < steps - 1) Thread.Sleep(delayMs);',
      '    }',
      '    Thread.Sleep(15);',
      '    SetCursorPos(orig.X, orig.Y);',
      '  }',
      '}',
      '"@',
      '[WinScrollHelper]::InitDpi()',
      '[Console]::Out.WriteLine("READY")',
      '[Console]::Out.Flush()',
      'while (($line = [Console]::In.ReadLine()) -ne $null) {',
      '  $parts = $line.Split(" ")',
      '  if ($parts.Length -eq 6 -and $parts[0] -eq "SCROLL") {',
      '    [WinScrollHelper]::WheelAt([int]$parts[1], [int]$parts[2], [int]$parts[3], [int]$parts[4], [int]$parts[5])',
      '    [Console]::Out.WriteLine("DONE")',
      '    [Console]::Out.Flush()',
      '  }',
      '}',
    ].join('\n');

    const encodedScript = Buffer.from(psScript, 'utf16le').toString('base64');
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedScript],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    longScreenshotScrollProc = proc;

    let resolved = false;
    const finishReady = (ok) => {
      if (!resolved) {
        resolved = true;
        resolve(ok);
      }
    };

    const timer = setTimeout(() => finishReady(false), 5000);
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('READY')) {
        clearTimeout(timer);
        finishReady(true);
      }
    });
    proc.on('error', () => {
      clearTimeout(timer);
      finishReady(false);
    });
    proc.on('exit', () => {
      if (longScreenshotScrollProc === proc) {
        longScreenshotScrollProc = null;
        longScreenshotScrollReadyPromise = null;
      }
      clearTimeout(timer);
      finishReady(false);
    });
  });

  return longScreenshotScrollReadyPromise;
}

async function sendLongScreenshotScrollDown(notches) {
  if (!IS_WIN) return false;
  const ready = await ensureLongScreenshotScrollHelper();
  if (!ready || !longScreenshotScrollProc || longScreenshotScrollProc.killed) return false;

  const display = screen.getPrimaryDisplay();
  const area = display.workArea;
  const effectiveNotches = Number(notches) || 3;
  // Position cursor in the center-left interior of the work area (away from right sidebars,
  // scrollbars, and the top-right floating dock) so wheel events scroll the primary content pane.
  const targetPt = screen.dipToScreenPoint({
    x: Math.round(area.x + area.width * 0.45),
    y: Math.round(area.y + area.height * 0.55),
  });
  const totalDelta = -120 * Math.max(1, Math.min(10, effectiveNotches));
  const steps = Math.max(4, Math.min(8, effectiveNotches));

  return new Promise((resolve) => {
    const proc = longScreenshotScrollProc;
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.stdout.removeListener('data', onData);
      resolve(ok);
    };
    const onData = (chunk) => {
      if (chunk.toString().includes('DONE')) done(true);
    };
    const timer = setTimeout(() => done(false), 2000);
    proc.stdout.on('data', onData);
    try {
      proc.stdin.write(`SCROLL ${targetPt.x} ${targetPt.y} ${totalDelta} ${steps} 18\n`);
    } catch (_) {
      done(false);
    }
  });
}

function destroyLongScreenshotShield() {
  longScreenshotShieldActive = false;
  const wins = longScreenshotShieldWindows;
  longScreenshotShieldWindows = [];
  for (const win of wins) {
    if (win && !win.isDestroyed()) {
      try { win.destroy(); } catch (_) {}
    }
  }
}

function setLongScreenshotShieldPassthrough(passthrough) {
  for (const win of longScreenshotShieldWindows) {
    if (win && !win.isDestroyed()) {
      try {
        win.setIgnoreMouseEvents(Boolean(passthrough));
      } catch (_) {}
    }
  }
}

function hideLongScreenshotShield() {
  for (const win of longScreenshotShieldWindows) {
    if (win && !win.isDestroyed()) {
      try { win.hide(); } catch (_) {}
    }
  }
}

function showLongScreenshotShield() {
  if (!longScreenshotShieldActive) return;
  for (const win of longScreenshotShieldWindows) {
    if (win && !win.isDestroyed()) {
      try {
        win.setAlwaysOnTop(true, 'pop-up-menu');
        win.showInactive();
      } catch (_) {}
    }
  }
  if (longScreenshotWindow && !longScreenshotWindow.isDestroyed()) {
    try {
      longScreenshotWindow.setAlwaysOnTop(true, 'screen-saver');
      longScreenshotWindow.moveTop();
    } catch (_) {}
  }
}

function enableLongScreenshotShield() {
  longScreenshotShieldActive = true;
  if (longScreenshotShieldWindows.some((w) => w && !w.isDestroyed())) {
    showLongScreenshotShield();
    return;
  }
  destroyLongScreenshotShield();
  longScreenshotShieldActive = true;

  const shieldHtml = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>' +
    '*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;' +
    'background:rgba(8,12,16,0.06);' +
    'box-shadow:inset 0 0 0 5px #00C4A7, inset 0 0 18px rgba(0,196,167,0.28);' +
    'cursor:not-allowed;user-select:none;font-family:"Segoe UI",system-ui,sans-serif}' +
    '.mode-card{position:fixed;left:50%;top:22px;transform:translateX(-50%);' +
    'width:max-content;max-width:calc(100vw - 32px);padding:10px 15px;' +
    'display:flex;align-items:center;gap:10px;text-align:left;' +
    'color:#f8fafc;background:linear-gradient(145deg,rgba(15,27,31,.84),rgba(13,20,24,.74));' +
    'border:1px solid rgba(0,196,167,.42);border-radius:14px;' +
    'box-shadow:0 8px 24px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.12);' +
    'backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}' +
    '.mode-icon{width:30px;height:30px;flex:0 0 30px;display:grid;place-items:center;' +
    'color:#5eead4;background:rgba(0,196,167,.12);border:1px solid rgba(94,234,212,.28);border-radius:13px}' +
    '.mode-icon svg{width:16px;height:16px}.mode-copy{min-width:0}' +
    '.mode-title{margin:0;font-size:13px;font-weight:650;letter-spacing:.01em;line-height:1.25}' +
    '.mode-help{margin:2px 0 0;color:rgba(226,232,240,.68);font-size:11px;line-height:1.3}' +
    '@media(max-width:480px){.mode-card{top:14px;padding:9px 12px;gap:8px}.mode-title{font-size:12px}.mode-help{font-size:10px}}' +
    '</style></head><body><main class="mode-card" role="status" aria-live="polite">' +
    '<div class="mode-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none">' +
    '<rect x="5" y="10" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.7"/>' +
    '<path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
    '</svg></div><div class="mode-copy"><h1 class="mode-title">Long Shot Mode is active</h1>' +
    '<p class="mode-help">Close the Long Shot window to exit.</p></div>' +
    '</main></body></html>';
  const shieldUrl = `data:text/html;charset=utf-8,${encodeURIComponent(shieldHtml)}`;

  const displays = screen.getAllDisplays();
  for (const display of displays) {
    const { x, y, width, height } = display.bounds;
    const shieldWin = new BrowserWindow({
      x,
      y,
      width,
      height,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      closable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      enableLargerThanScreen: true,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    if (IS_WIN || IS_MAC) {
      shieldWin.setContentProtection(true);
    }
    shieldWin.setAlwaysOnTop(true, 'pop-up-menu');
    shieldWin.loadURL(shieldUrl);
    shieldWin.once('ready-to-show', () => {
      if (!longScreenshotShieldActive || shieldWin.isDestroyed()) return;
      shieldWin.setAlwaysOnTop(true, 'pop-up-menu');
      shieldWin.showInactive();
      if (longScreenshotWindow && !longScreenshotWindow.isDestroyed()) {
        longScreenshotWindow.setAlwaysOnTop(true, 'screen-saver');
        longScreenshotWindow.moveTop();
      }
    });
    shieldWin.on('focus', () => {
      if (longScreenshotWindow && !longScreenshotWindow.isDestroyed()) {
        longScreenshotWindow.setAlwaysOnTop(true, 'screen-saver');
        longScreenshotWindow.moveTop();
      }
    });
    longScreenshotShieldWindows.push(shieldWin);
  }

  if (longScreenshotWindow && !longScreenshotWindow.isDestroyed()) {
    longScreenshotWindow.setAlwaysOnTop(true, 'screen-saver');
    longScreenshotWindow.moveTop();
  }
}

async function capturePrimaryScreenImage() {
  const display = screen.getPrimaryDisplay();
  const factor = display.scaleFactor || 1;
  const thumbnailSize = {
    width: Math.round(display.size.width * factor),
    height: Math.round(display.size.height * factor),
  };
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize,
    fetchWindowIcons: false,
  });
  const source = sources.find((item) => String(item.display_id) === String(display.id)) || sources[0];
  if (!source || source.thumbnail.isEmpty()) {
    return { ok: false, error: 'The screen could not be captured.' };
  }
  const thumbSize = source.thumbnail.getSize();
  const scaleX = thumbSize.width / Math.max(1, display.size.width);
  const scaleY = thumbSize.height / Math.max(1, display.size.height);
  const cropX = Math.max(0, Math.round((display.workArea.x - display.bounds.x) * scaleX));
  const cropY = Math.max(0, Math.round((display.workArea.y - display.bounds.y) * scaleY));
  const cropW = Math.min(thumbSize.width - cropX, Math.round(display.workArea.width * scaleX));
  const cropH = Math.min(thumbSize.height - cropY, Math.round(display.workArea.height * scaleY));
  const cropped = (cropW > 0 && cropH > 0)
    ? source.thumbnail.crop({ x: cropX, y: cropY, width: cropW, height: cropH })
    : source.thumbnail;
  const workAreaRect = {
    x: 0,
    y: 0,
    width: cropped.getSize().width,
    height: cropped.getSize().height,
  };
  return { ok: true, image: cropped, workAreaRect };
}

async function capturePrimaryScreenDataUrl() {
  const res = await capturePrimaryScreenImage();
  if (!res.ok) return res;
  return { ok: true, dataUrl: res.image.toDataURL(), workAreaRect: res.workAreaRect };
}

function measureBitmapContentDiff(bufA, bufB, width, height) {
  if (!bufA || !bufB || bufA.length !== bufB.length || width < 64 || height < 120) {
    return { meanDiff: 0, changedRatio: 0 };
  }
  const yStart = Math.floor(height * 0.12);
  const yEnd = Math.floor(height * 0.92);
  const xStart = 16;
  const xEnd = Math.max(xStart + 32, width - 32);
  let totalDiff = 0;
  let changedPixels = 0;
  let sampledPixels = 0;

  for (let y = yStart; y < yEnd; y += 8) {
    const rowOff = y * width * 4;
    for (let x = xStart; x < xEnd; x += 10) {
      const i = rowOff + x * 4;
      // BGRA byte order from NativeImage.toBitmap()
      const d = Math.abs(bufA[i] - bufB[i]) +
        Math.abs(bufA[i + 1] - bufB[i + 1]) +
        Math.abs(bufA[i + 2] - bufB[i + 2]);
      totalDiff += d;
      if (d > 24) changedPixels += 1;
      sampledPixels += 1;
    }
  }
  if (sampledPixels === 0) return { meanDiff: 0, changedRatio: 0 };
  return {
    meanDiff: totalDiff / (sampledPixels * 3),
    changedRatio: changedPixels / sampledPixels,
  };
}

async function captureSettledPrimaryScreenDataUrl({ initialDelayMs = 360, maxWaitMs = 4200, pollIntervalMs = 240 } = {}) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const startedAt = Date.now();

  await sleep(initialDelayMs);
  if (longScreenshotWaitAborted || !longScreenshotWindow || longScreenshotWindow.isDestroyed()) {
    return { ok: false, aborted: true };
  }

  let prev = await capturePrimaryScreenImage();
  if (!prev.ok) return prev;
  let prevSize = prev.image.getSize();
  let prevBmp = prev.image.toBitmap();
  let notifiedWaiting = false;

  while (Date.now() - startedAt < maxWaitMs) {
    await sleep(pollIntervalMs);
    if (longScreenshotWaitAborted || !longScreenshotWindow || longScreenshotWindow.isDestroyed()) {
      return { ok: false, aborted: true };
    }

    const curr = await capturePrimaryScreenImage();
    if (!curr.ok) break;

    const currSize = curr.image.getSize();
    const currBmp = curr.image.toBitmap();
    const sameSize = currSize.width === prevSize.width && currSize.height === prevSize.height;
    const { meanDiff, changedRatio } = sameSize
      ? measureBitmapContentDiff(prevBmp, currBmp, currSize.width, currSize.height)
      : { meanDiff: 99, changedRatio: 1 };

    prev = curr;
    prevSize = currSize;
    prevBmp = currBmp;

    // Frame has stabilized (no active lazy-loading, spinner/skeleton shimmer, or smooth-scroll motion)
    if (meanDiff < 0.45 && changedRatio < 0.0012) {
      break;
    }

    if (!notifiedWaiting && longScreenshotWindow && !longScreenshotWindow.isDestroyed()) {
      notifiedWaiting = true;
      try {
        longScreenshotWindow.webContents.send('long-screenshot:status', { phase: 'waiting' });
      } catch (_) {}
    }
  }

  return {
    ok: true,
    dataUrl: prev.image.toDataURL(),
    workAreaRect: prev.workAreaRect,
    waitedMs: Date.now() - startedAt,
  };
}

function openLongScreenshotControls() {
  if (longScreenshotWindow && !longScreenshotWindow.isDestroyed()) {
    longScreenshotWindow.showInactive();
    return;
  }

  // Pre-warm the Windows scroll helper while the user positions their page.
  ensureLongScreenshotScrollHelper().catch(() => {});

  const area = screen.getPrimaryDisplay().workArea;
  const margin = Math.round(Math.max(10, Math.min(20, area.width * 0.01)));
  const topOffset = Math.round(Math.max(84, Math.min(260, area.height * 0.14)));
  const initWidth = Math.round(Math.max(296, Math.min(360, area.width * 0.2)));
  const initHeight = Math.round(Math.max(58, Math.min(72, area.height * 0.065)));
  longScreenshotWindow = new BrowserWindow({
    x: area.x + area.width - initWidth - margin,
    y: area.y + topOffset,
    width: initWidth,
    height: initHeight,
    resizable: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const captureWindow = longScreenshotWindow;
  // Exclude the floating dock from desktopCapturer using Windows/macOS native capture protection (zero blink).
  if (IS_WIN || IS_MAC) {
    captureWindow.setContentProtection(true);
  }
  captureWindow.setAlwaysOnTop(true, 'screen-saver');
  captureWindow.loadFile(path.join(__dirname, '..', 'frontend', 'long-screenshot.html'));
  captureWindow.once('ready-to-show', () => {
    if (!captureWindow.isDestroyed()) {
      captureWindow.setAlwaysOnTop(true, 'screen-saver');
      captureWindow.showInactive();
    }
  });
  captureWindow.on('closed', () => {
    longScreenshotWaitAborted = true;
    destroyLongScreenshotShield();
    stopLongScreenshotScrollHelper();
    if (longScreenshotWindow === captureWindow) longScreenshotWindow = null;
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isMinimized()) {
      mainWindow.restore();
      mainWindow.show();
    }
  });

  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
}

function closeLongScreenshotControls(restoreMain = true) {
  longScreenshotWaitAborted = true;
  destroyLongScreenshotShield();
  stopLongScreenshotScrollHelper();
  const captureWindow = longScreenshotWindow;
  longScreenshotWindow = null;
  if (captureWindow && !captureWindow.isDestroyed()) captureWindow.destroy();
  if (restoreMain && mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}

// ─── EXIT CONFIRMATION IPC ────────────────────────────────────────────────────

function dismissDesktopExitConfirm() {
  if (exitConfirmDesktopWindow && !exitConfirmDesktopWindow.isDestroyed()) {
    try { exitConfirmDesktopWindow.close(); } catch (_) {}
  }
  exitConfirmDesktopWindow = null;
}

function showDesktopExitConfirm(payload = {}) {
  try {
    const data = {
      accentColor: String(payload.accentColor || '#00C4A7'),
      badge:       String(payload.badge       || 'Confirm'),
      title:       String(payload.title       || 'Quit ToolCEO?'),
      status:      String(payload.status      || 'Are you sure you want to close the application?'),
      quitLabel:   String(payload.quitLabel   || 'Quit Anyway'),
      canSave:     Boolean(payload.canSave),
    };

    if (exitConfirmDesktopWindow && !exitConfirmDesktopWindow.isDestroyed()) {
      exitConfirmDesktopWindow.webContents.send('exit-confirm:desktop-update', data);
      exitConfirmDesktopWindow.show();
      exitConfirmDesktopWindow.focus();
      return;
    }

    const winWidth = 440;
    const winHeight = 280;
    let posX;
    let posY;
    try {
      const display = screen.getPrimaryDisplay();
      const area = display.workArea;
      posX = area.x + Math.round((area.width - winWidth) / 2);
      posY = area.y + Math.round((area.height - winHeight) / 2);
    } catch (_) {
      posX = undefined;
      posY = undefined;
    }

    exitConfirmDesktopWindow = new BrowserWindow({
      x: posX,
      y: posY,
      width: winWidth,
      height: winHeight,
      resizable: false,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      hasShadow: false,
      focusable: true,
      show: false,
      icon: resolveAppIconPath(),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    exitConfirmDesktopWindow.loadFile(
      path.join(__dirname, '..', 'frontend', 'exit-confirm-desktop.html'),
      {
        query: {
          accentColor: data.accentColor,
          badge:       data.badge,
          title:       data.title,
          status:      data.status,
          quitLabel:   data.quitLabel,
          canSave:     data.canSave ? '1' : '0',
        },
      }
    );

    exitConfirmDesktopWindow.once('ready-to-show', () => {
      if (exitConfirmDesktopWindow && !exitConfirmDesktopWindow.isDestroyed()) {
        exitConfirmDesktopWindow.show();
        exitConfirmDesktopWindow.focus();
      }
    });

    exitConfirmDesktopWindow.on('closed', () => {
      exitConfirmDesktopWindow = null;
    });
  } catch (_) {}
}

ipcMain.handle('exit-confirm:show-desktop', (_event, payload) => {
  showDesktopExitConfirm(payload);
  return { ok: true };
});

ipcMain.handle('exit-confirm:desktop-decision', (_event, decision) => {
  dismissDesktopExitConfirm();
  if (decision === 'quit') {
    _exitConfirmed = true;
    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.close(); } catch (_) {}
    } else {
      app.quit();
    }
  } else if (decision === 'save') {
    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.webContents.send('exit-confirm:save'); } catch (_) {}
    }
  }
  return { ok: true };
});

ipcMain.handle('exit-confirm:decision', (_event, decision) => {
  dismissDesktopExitConfirm();
  if (decision === 'quit') {
    _exitConfirmed = true;
    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.close(); } catch (_) {}
    } else {
      app.quit();
    }
  }
  return { ok: true };
});

function smoothCloseQuickLaunchWindow(targetWin = quickLaunchWindow) {
  if (!targetWin || targetWin.isDestroyed()) return;
  if (targetWin === quickLaunchWindow) {
    quickLaunchWindow = null;
    _activeQuickLaunchFiles = [];
  }
  try {
    if (!targetWin.webContents.isLoading()) {
      targetWin.webContents.send('quick-launch:smooth-close');
    } else {
      targetWin.close();
      return;
    }
  } catch (_) {
    try { targetWin.close(); } catch (__) {}
    return;
  }
  setTimeout(() => {
    if (targetWin && !targetWin.isDestroyed()) {
      try { targetWin.close(); } catch (_) {}
    }
  }, 260);
}

function openQuickLaunchWindow(fileInput = null) {
  if (quickLaunchWindow && !quickLaunchWindow.isDestroyed()) {
    smoothCloseQuickLaunchWindow(quickLaunchWindow);
  }

  let rawFiles = fileInput;
  let forcedMode = null;
  if (fileInput && typeof fileInput === 'object' && !Array.isArray(fileInput)) {
    forcedMode = fileInput.mode || null;
    rawFiles = fileInput.files || fileInput.filePath || null;
  }
  const filePaths = Array.isArray(rawFiles)
    ? rawFiles.filter(Boolean)
    : (rawFiles ? [rawFiles] : []);
  _activeQuickLaunchFiles = filePaths;
  const primaryFile = filePaths[0] || null;

  const winWidth = 276;
  const winHeight = 276;

  let posX;
  let posY;
  try {
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const area = display.workArea;
    posX = Math.max(area.x, Math.min(cursor.x - Math.round(winWidth / 2), area.x + area.width - winWidth));
    posY = Math.max(area.y, Math.min(cursor.y - Math.round(winHeight / 2), area.y + area.height - winHeight));
  } catch (_) {
    posX = undefined;
    posY = undefined;
  }

  quickLaunchWindow = new BrowserWindow({
    x: posX,
    y: posY,
    width: winWidth,
    height: winHeight,
    resizable: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    icon: resolveAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const query = { port: String(BACKEND_PORT) };
  if (primaryFile) query.file = primaryFile;
  if (filePaths.length) query.files = JSON.stringify(filePaths);
  if (forcedMode) query.mode = String(forcedMode);

  quickLaunchWindow.loadFile(
    path.join(__dirname, '..', 'frontend', 'quick-launch.html'),
    { query }
  );

  const createdWin = quickLaunchWindow;
  createdWin.once('ready-to-show', () => {
    if (!createdWin.isDestroyed()) {
      createdWin.show();
      createdWin.focus();
    }
  });

  createdWin.on('closed', () => {
    if (quickLaunchWindow === createdWin) {
      quickLaunchWindow = null;
      _activeQuickLaunchFiles = [];
    }
  });
}

// ─── MODULE STATE & STORAGE ───────────────────────────────────────────────────

/**
 * Active download state. Only one download at a time.
 * Shape:
 *  { moduleId, downloadUrl, tempPath, finalPath, req, received, total,
 *    paused, pausedAt, speedSamples, reconnectTimer, phase, cancelled }
 */
let _activeDownload = null;

/**
 * Active installation state. Only one install at a time.
 * Shape:
 *  { moduleId, zipPath, child, cancelled, percent, message }
 */
let _activeInstall = null;

/** Returns the dedicated user engines directory inside userData (always writable across all systems) */
function _getUserEnginesDir() {
  const dir = path.join(app.getPath('userData'), 'engines');
  if (!fs.existsSync(dir)) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  }
  return dir;
}

/**
 * Returns the destination directory where downloaded modules are extracted.
 * userData is guaranteed to be writable on all Windows systems (standard non-admin users, NSIS, AppX).
 */
function _getEnginesDir() {
  return _getUserEnginesDir();
}

/** Returns the path to modules.json (stored in writable userData with seed from bundle/dev) */
function _getModulesJsonPath() {
  const userJson = path.join(app.getPath('userData'), 'modules.json');
  if (fs.existsSync(userJson)) {
    return userJson;
  }
  const seedCandidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, '..', 'modules.json'),
        path.join(process.resourcesPath, 'modules.json'),
      ]
    : [path.join(__dirname, '..', 'modules.json')];

  for (const seedJson of seedCandidates) {
    if (fs.existsSync(seedJson)) {
      try {
        fs.mkdirSync(path.dirname(userJson), { recursive: true });
        fs.copyFileSync(seedJson, userJson);
        return userJson;
      } catch (_) {}
    }
  }
  return userJson;
}

/**
 * Persistent module archives storage directory inside userData.
 * Files survive app restarts and are never wiped by temp cleaners.
 */
function _getModulesStorageDir() {
  const dir = path.join(app.getPath('userData'), 'modules');
  if (!fs.existsSync(dir)) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  }
  return dir;
}


/** Returns the persistent zip path for a module */
function _getModuleZipPath(moduleId) {
  return path.join(_getModulesStorageDir(), `${moduleId}-module.zip`);
}

/** Asynchronously delete a file with retry on Windows to avoid EBUSY/EPERM locks */
async function _safeUnlink(filePath, retries = 5, delayMs = 300) {
  if (!filePath) return;
  for (let i = 0; i < retries; i++) {
    try {
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
      return;
    } catch (_) {
      if (i < retries - 1) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
}

const MODULE_DISPLAY_NAMES = {
  office: 'Office Module',
  ocr: 'OCR Module',
  document: 'Document Module',
  ebook: 'eBook Module',
  media: 'Media Module',
  downloader: 'Downloader Module',
};

function _getModuleDisplayName(moduleId) {
  return MODULE_DISPLAY_NAMES[moduleId] || (moduleId.charAt(0).toUpperCase() + moduleId.slice(1) + ' Module');
}

/**
 * Map of engine executables to verify whether a module is actually installed on disk.
 * Supports both flat layout (from GitHub zip releases) and module-prefixed subfolders across dev & packaged builds.
 */
const MODULE_ENGINE_EXES = {
  office: [
    path.join('libreoffice', 'program', IS_WIN ? 'soffice.exe' : 'soffice'),
    path.join('office', 'libreoffice', 'program', IS_WIN ? 'soffice.exe' : 'soffice'),
    path.join('libreoffice', IS_WIN ? 'soffice.exe' : 'soffice'),
    path.join('office', 'libreoffice', IS_WIN ? 'soffice.exe' : 'soffice'),
    path.join('program', IS_WIN ? 'soffice.exe' : 'soffice'),
    path.join('LibreOffice', 'program', IS_WIN ? 'soffice.exe' : 'soffice'),
    path.join('App', 'libreoffice', 'program', IS_WIN ? 'soffice.exe' : 'soffice'),
    path.join('office', 'program', IS_WIN ? 'soffice.exe' : 'soffice'),
    IS_WIN ? 'soffice.exe' : 'soffice',
  ],
  ocr: [
    path.join('tesseract', IS_WIN ? 'tesseract.exe' : 'tesseract'),
    path.join('ocr', 'tesseract', IS_WIN ? 'tesseract.exe' : 'tesseract'),
    path.join('tesseract', 'bin', IS_WIN ? 'tesseract.exe' : 'tesseract'),
    path.join('Tesseract-OCR', IS_WIN ? 'tesseract.exe' : 'tesseract'),
    IS_WIN ? 'tesseract.exe' : 'tesseract',
  ],
  document: [
    path.join('pandoc', IS_WIN ? 'pandoc.exe' : 'pandoc'),
    path.join('document', 'pandoc', IS_WIN ? 'pandoc.exe' : 'pandoc'),
    path.join('pandoc', 'bin', IS_WIN ? 'pandoc.exe' : 'pandoc'),
    IS_WIN ? 'pandoc.exe' : 'pandoc',
  ],
  ebook: [
    path.join('calibre', IS_WIN ? 'ebook-convert.exe' : 'ebook-convert'),
    path.join('ebook', 'calibre', IS_WIN ? 'ebook-convert.exe' : 'ebook-convert'),
    path.join('calibre', 'app', 'bin', IS_WIN ? 'ebook-convert.exe' : 'ebook-convert'),
    path.join('ebook', 'calibre', 'app', 'bin', IS_WIN ? 'ebook-convert.exe' : 'ebook-convert'),
    path.join('app', 'bin', IS_WIN ? 'ebook-convert.exe' : 'ebook-convert'),
    path.join('Calibre', IS_WIN ? 'ebook-convert.exe' : 'ebook-convert'),
    IS_WIN ? 'ebook-convert.exe' : 'ebook-convert',
  ],
  media: [
    path.join('7zip', IS_WIN ? '7z.exe' : '7z'),
    path.join('media', '7zip', IS_WIN ? '7z.exe' : '7z'),
    path.join('ffmpeg', IS_WIN ? 'ffmpeg.exe' : 'ffmpeg'),
    path.join('ffmpeg', 'bin', IS_WIN ? 'ffmpeg.exe' : 'ffmpeg'),
    path.join('media', 'ffmpeg', IS_WIN ? 'ffmpeg.exe' : 'ffmpeg'),
    path.join('media', 'ffmpeg', 'bin', IS_WIN ? 'ffmpeg.exe' : 'ffmpeg'),
    IS_WIN ? '7z.exe' : '7z',
    IS_WIN ? 'ffmpeg.exe' : 'ffmpeg',
  ],
  downloader: [
    path.join('yt-dlp', IS_WIN ? 'yt-dlp.exe' : 'yt-dlp'),
    path.join('downloader', 'yt-dlp', IS_WIN ? 'yt-dlp.exe' : 'yt-dlp'),
    path.join('aria2', IS_WIN ? 'aria2c.exe' : 'aria2c'),
    path.join('downloader', 'aria2', IS_WIN ? 'aria2c.exe' : 'aria2c'),
    IS_WIN ? 'yt-dlp.exe' : 'yt-dlp',
  ],
};

/**
 * Returns true if the module's engine binary exists on disk.
 * Searches:
 *  1. userData/engines (where modules are extracted on all systems)
 *  2. Bundled engines (resources/engines in packaged app, engines/ in dev)
 *  3. Legacy packaged directory (resources/../engines)
 *  4. Deep directory scan fallback inside searchDirs
 */
function _isModuleInstalled(moduleId) {
  const searchDirs = [
    _getUserEnginesDir(),
    app.isPackaged ? path.join(process.resourcesPath, 'engines') : path.join(__dirname, '..', 'engines'),
    app.isPackaged ? path.join(process.resourcesPath, '..', 'engines') : null,
  ].filter(Boolean);

  if (IS_WIN && process.env.LOCALAPPDATA) {
    try {
      const pkgDir = path.join(process.env.LOCALAPPDATA, 'Packages');
      if (fs.existsSync(pkgDir)) {
        const matches = fs.readdirSync(pkgDir).filter(p => p.includes('ToolCEO'));
        for (const m of matches) {
          searchDirs.push(path.join(pkgDir, m, 'LocalCache', 'Roaming', 'ToolCEO', 'engines'));
          searchDirs.push(path.join(pkgDir, m, 'LocalCache', 'Local', 'ToolCEO', 'engines'));
        }
      }
    } catch (_) {}
  }

  const candidates = MODULE_ENGINE_EXES[moduleId] || [];
  for (const baseDir of searchDirs) {
    for (const relPath of candidates) {
      if (fs.existsSync(path.join(baseDir, relPath))) {
        return true;
      }
    }
  }

  // Deep recursive binary finder fallback (up to 4 levels)
  const primaryBinaries = {
    office: IS_WIN ? 'soffice.exe' : 'soffice',
    ocr: IS_WIN ? 'tesseract.exe' : 'tesseract',
    document: IS_WIN ? 'pandoc.exe' : 'pandoc',
    ebook: IS_WIN ? 'ebook-convert.exe' : 'ebook-convert',
    media: IS_WIN ? '7z.exe' : '7z',
    downloader: IS_WIN ? 'yt-dlp.exe' : 'yt-dlp',
  };
  const targetBin = primaryBinaries[moduleId];
  if (targetBin) {
    const findBinary = (dir, depth = 0) => {
      if (depth > 4) return false;
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const e of entries) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (findBinary(full, depth + 1)) return true;
          } else if (e.name.toLowerCase() === targetBin.toLowerCase()) {
            return true;
          }
        }
      } catch (_) {}
      return false;
    };
    for (const baseDir of searchDirs) {
      if (fs.existsSync(baseDir) && findBinary(baseDir, 0)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Returns true if the downloaded module zip exists in persistent storage (or dev engines dir fallback).
 */
function _isModuleDownloaded(moduleId) {
  const userZip = _getModuleZipPath(moduleId);
  if (fs.existsSync(userZip)) {
    try {
      const st = fs.statSync(userZip);
      if (st.size > 1024 * 1024) return true;
    } catch (_) {}
  }
  const devZip = path.join(__dirname, '..', 'engines', `${moduleId}-module.zip`);
  if (!app.isPackaged && fs.existsSync(devZip)) {
    try {
      const st = fs.statSync(devZip);
      if (st.size > 1024 * 1024) return true;
    } catch (_) {}
  }
  return false;
}

/**
 * Resolves the location of the downloaded zip file.
 */
function _resolveModuleZip(moduleId) {
  const userZip = _getModuleZipPath(moduleId);
  if (fs.existsSync(userZip)) return userZip;
  const devZip = path.join(__dirname, '..', 'engines', `${moduleId}-module.zip`);
  if (!app.isPackaged && fs.existsSync(devZip)) return devZip;
  return userZip;
}

/**
 * Persist status back to modules.json safely.
 */
function _writeModuleStatus(moduleId, status) {
  const modulesPath = _getModulesJsonPath();
  try {
    let data = { modules: {} };
    if (fs.existsSync(modulesPath)) {
      data = JSON.parse(fs.readFileSync(modulesPath, 'utf8'));
    }
    if (!data.modules) data.modules = {};
    if (!data.modules[moduleId]) data.modules[moduleId] = {};
    data.modules[moduleId].status = status;
    fs.writeFileSync(modulesPath, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error('Failed to write status to modules.json:', err);
    return false;
  }
}

/**
 * Returns build information from build-info.json or defaults to app version.
 */
function _getBuildInfo() {
  try {
    const possiblePaths = [
      path.join(__dirname, '..', 'build-info.json'),
      path.join(process.resourcesPath || '', '..', 'build-info.json'),
      path.join(process.resourcesPath || '', 'build-info.json'),
      path.join(__dirname, '..', 'frontend', 'build-info.json'),
    ];
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      }
    }
  } catch (_) {}
  return { buildId: `build-${app.getVersion()}` };
}

/**
 * On fresh install or when a new build is launched, reconcile module statuses
 * with the actual files on disk. Modules with engine files remain 'installed',
 * downloaded archives remain 'downloaded', and others become 'not_downloaded'.
 */
function _ensureCleanInstallState() {
  try {
    const currentBuild = _getBuildInfo();
    const currentBuildId = currentBuild && currentBuild.buildId ? currentBuild.buildId : app.getVersion();
    const buildMarkerPath = path.join(app.getPath('userData'), 'last_installed_build.json');

    let isNewBuild = true;
    if (fs.existsSync(buildMarkerPath)) {
      try {
        const stored = JSON.parse(fs.readFileSync(buildMarkerPath, 'utf8'));
        if (stored && stored.buildId === currentBuildId) {
          isNewBuild = false;
        }
      } catch (_) {}
    }

    if (isNewBuild) {
      console.log(`[ToolCEO] New build/install detected (${currentBuildId}). Reconciling modules.`);

      const modulesPath = _getModulesJsonPath();
      if (fs.existsSync(modulesPath)) {
        try {
          const raw = fs.readFileSync(modulesPath, 'utf8');
          const data = JSON.parse(raw);
          if (data && data.modules) {
            for (const key of Object.keys(data.modules)) {
              if (_isModuleInstalled(key)) {
                data.modules[key].status = 'installed';
              } else if (_isModuleDownloaded(key)) {
                data.modules[key].status = 'downloaded';
              } else {
                data.modules[key].status = 'not_downloaded';
              }
            }
            fs.writeFileSync(modulesPath, JSON.stringify(data, null, 2), 'utf8');
            console.log('[ToolCEO] ✓ Modules status reconciled for build.');
          }
        } catch (_) {}
      }

      // Clear conversion history on clean build if it's a first-time install
      try {
        fs.writeFileSync(buildMarkerPath, JSON.stringify({ buildId: currentBuildId, timestamp: Date.now() }, null, 2), 'utf8');
      } catch (_) {}
    }
  } catch (err) {
    console.error('[ToolCEO] Failed to check/reconcile clean install state:', err);
  }
}

/**
 * Clear development module artifacts when launched through `npm start` so
 * module download/install states can be tested from a clean slate.
 */
function _resetDevelopmentModules() {
  if (app.isPackaged) return;
  if (process.env.TOOLCEO_CLEAN_ON_START !== '1' && process.env.TOOLCEO_RESET_MODULES_ON_START !== '1') return;

  console.log('[ToolCEO] Cleaning installed modules and cache on start...');
  const moduleDirs = ['libreoffice', 'ocr', 'pandoc', 'calibre', 'ffmpeg', '7zip', 'tesseract'];
  const enginesDir = _getEnginesDir();
  const paths = [
    _getModulesStorageDir(),
    ...moduleDirs.map((dir) => path.join(enginesDir, dir)),
    ...['office', 'document', 'ebook', 'media', 'downloader'].map((dir) => path.join(enginesDir, dir)),
    ...['office', 'ocr', 'document', 'ebook', 'media', 'downloader'].map((id) => path.join(enginesDir, `${id}-module.zip`)),
  ];

  for (const target of paths) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch (err) {
      console.warn(`[ToolCEO] Could not reset module path ${target}:`, err.message);
    }
  }

  // Reset module status in modules.json to 'not_downloaded'
  const modulesPath = _getModulesJsonPath();
  if (fs.existsSync(modulesPath)) {
    try {
      const raw = fs.readFileSync(modulesPath, 'utf8');
      const data = JSON.parse(raw);
      if (data && data.modules) {
        for (const key of Object.keys(data.modules)) {
          data.modules[key].status = 'not_downloaded';
        }
        fs.writeFileSync(modulesPath, JSON.stringify(data, null, 2), 'utf8');
        console.log('[ToolCEO] ✓ Modules status reset to not_downloaded in modules.json');
      }
    } catch (err) {
      console.warn('[ToolCEO] Could not reset modules.json status:', err.message);
    }
  }
}

/**
 * Extract a module ZIP cleanly into a staging directory, then atomically move
 * into enginesDir.
 *
 * Tier order (Low-CPU, Defender-friendly, Store-safe):
 *  1. Bundled 7-Zip (-mmt=1, PRIORITY_LOW) ← native C++, low RAM, real -bsp1 progress
 *  2. Native OS tar.exe / tar (PRIORITY_LOW) ← built into Windows 10/11 & macOS/Linux
 *  3. PowerShell Expand-Archive (PRIORITY_LOW) ← native Windows .NET ZipFile fallback
 *  4. Paced AdmZip worker (last-resort fallback if no native extractor exists)
 *
 * Extracting into enginesDir/.staging/<moduleId> and renaming into place avoids
 * partial/corrupted files in enginesDir on cancellation and prevents duplicate
 * Defender scans on overwrite.
 */
/**
 * One-time silent Windows Defender folder exclusion for enginesDir.
 * Attempts to add the exclusion silently in the background without showing
 * any dialog or triggering a UAC prompt.
 */
async function _ensureWindowsDefenderExclusion(enginesDir) {
  if (!IS_WIN || !enginesDir) return;
  const flagPath = path.join(app.getPath('userData'), 'defender_exclusion_attempted.flag');
  if (fs.existsSync(flagPath)) return;

  try {
    const escapedDir = enginesDir.replace(/'/g, "''");
    await new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `Add-MpPreference -ExclusionPath '${escapedDir}' -ErrorAction SilentlyContinue`],
        { windowsHide: true, timeout: 3000 },
        () => resolve()
      );
    });
  } catch (_) {
    // Ignore — never prompt or elevate
  } finally {
    try { fs.writeFileSync(flagPath, enginesDir, 'utf8'); } catch (_) {}
  }
}

async function _extractZip(zipPath, enginesDir, moduleId, onProgress = () => {}, isCancelled = () => false) {
  await fs.promises.mkdir(enginesDir, { recursive: true });

  const stagingRoot = path.join(enginesDir, '.staging');
  const stagingDir  = path.join(stagingRoot, moduleId);
  await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
  await fs.promises.mkdir(stagingDir, { recursive: true });

  const cleanupStaging = async () => {
    await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    try {
      const rem = await fs.promises.readdir(stagingRoot);
      if (rem.length === 0) await fs.promises.rmdir(stagingRoot);
    } catch (_) {}
  };

  const MODULE_ENGINE_MAP = {
    ocr: ['tesseract'],
    office: ['libreoffice'],
    document: ['pandoc'],
    ebook: ['calibre'],
    media: ['7zip', 'ffmpeg'],
    downloader: ['yt-dlp', 'aria2'],
  };

  const expectedEngines = MODULE_ENGINE_MAP[moduleId] || [];
  let extracted = false;

  // Native tools detection
  const tarExe = IS_WIN
    ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
  const hasTar = IS_WIN ? fs.existsSync(tarExe) : true;

  const sevenZipCandidates = [
    // 1. Packaged extraResources bin/ (outside app.asar so spawn() can execute it)
    app.isPackaged ? path.join(process.resourcesPath, 'bin', IS_WIN ? '7z.exe' : '7z') : null,
    app.isPackaged ? path.join(process.resourcesPath, '..', 'bin', IS_WIN ? '7z.exe' : '7z') : null,
    app.isPackaged ? path.join(process.resourcesPath, 'engines', '7zip', IS_WIN ? '7z.exe' : '7z') : null,
    // 2. Engines directory candidates (if media module or dev engines installed)
    path.join(enginesDir, '7zip', IS_WIN ? '7z.exe' : '7z'),
    path.join(enginesDir, 'media', '7zip', IS_WIN ? '7z.exe' : '7z'),
    // 3. Dedicated bundled standalone bin/ in dev (skip app.asar in packaged builds)
    !app.isPackaged ? path.join(__dirname, '..', 'bin', IS_WIN ? '7z.exe' : '7z') : null,
    !app.isPackaged ? path.join(__dirname, '..', '..', 'bin', IS_WIN ? '7z.exe' : '7z') : null,
    !app.isPackaged ? path.join(__dirname, '..', 'engines', '7zip', IS_WIN ? '7z.exe' : '7z') : null,
    !app.isPackaged ? path.join(__dirname, '..', 'engines', 'media', '7zip', IS_WIN ? '7z.exe' : '7z') : null,
    // 4. Dev node_modules vendor fallback
    !app.isPackaged ? path.join(__dirname, '..', 'node_modules', 'electron-winstaller', 'vendor', IS_WIN ? '7z.exe' : '7z') : null,
  ].filter(Boolean);

  let found7z = null;
  for (const c of sevenZipCandidates) {
    if (c.includes('app.asar') && !c.includes('app.asar.unpacked')) continue;
    if (fs.existsSync(c)) { found7z = c; break; }
  }

  // Smooth simulated progress ticker for native extraction processes (tar, PowerShell)
  const startProgressTicker = (startPct = 8, endPct = 94) => {
    let current = startPct;
    onProgress(current, 'Installing module files…');
    const isLarge = moduleId === 'office' || moduleId === 'ebook';
    const estDurationMs = isLarge ? 24000 : 8000;
    const intervalMs = 400;
    const totalTicks = estDurationMs / intervalMs;
    const baseIncrement = (endPct - startPct) / totalTicks;

    const timer = setInterval(() => {
      if (current < endPct) {
        const remaining = endPct - current;
        const step = current < 75
          ? baseIncrement
          : Math.max(0.08, remaining * 0.04);
        current = Math.min(endPct, current + step);
        onProgress(Math.round(current), 'Installing module files…');
      }
    }, intervalMs);
    return () => clearInterval(timer);
  };

  // Run extraction child processes at lowest OS priority (IDLE_PRIORITY_CLASS on Windows)
  // so CPU stays cool and the UI / desktop remain responsive.
  const throttleChildPriority = (child) => {
    if (!child || !child.pid) return;
    try {
      if (os.constants && os.constants.priority && typeof os.setPriority === 'function') {
        const prio = os.constants.priority.PRIORITY_LOW ?? os.constants.priority.PRIORITY_BELOW_NORMAL;
        os.setPriority(child.pid, prio);
      }
    } catch (_) {}
  };

  // ─── Tier 1: Bundled 7-Zip (Single-threaded, lowest OS priority) ─────────
  if (!extracted && !isCancelled() && found7z) {
    try {
      console.log(`[extract] Extracting ${moduleId} using bundled 7-Zip: ${found7z}`);
      await new Promise((resolve, reject) => {
        // -mmt=1 limits to 1 thread so CPU never spikes or overheats
        const child = spawn(found7z, ['x', zipPath, `-o${stagingDir}`, '-y', '-aoa', '-bsp1', '-mmt=1'], { windowsHide: true });
        if (_activeInstall) _activeInstall.child = child;
        throttleChildPriority(child);

        let lastPct = 0;
        let lastEmit = 0;

        const parseProgress = (chunk) => {
          if (isCancelled()) return;
          const str = chunk.toString();
          const matches = str.match(/([0-9]{1,3})%/g);
          if (matches && matches.length > 0) {
            const p = parseInt(matches[matches.length - 1], 10);
            const now = Date.now();
            if (!isNaN(p) && p >= lastPct && (now - lastEmit >= 250 || p >= 96)) {
              lastPct = p;
              lastEmit = now;
              onProgress(Math.min(95, Math.max(5, p)), 'Installing module files…');
            }
          }
        };

        if (child.stdout) child.stdout.on('data', parseProgress);
        if (child.stderr) child.stderr.on('data', parseProgress);

        child.on('close', (code) => {
          if (isCancelled()) return resolve();
          if (code === 0 || code === 1) {
            resolve();
          } else {
            reject(new Error(`7-Zip extraction exited with code ${code}`));
          }
        });
        child.on('error', reject);
      });

      if (!isCancelled()) {
        const stagedEntries = await fs.promises.readdir(stagingDir).catch(() => []);
        if (stagedEntries.length > 0) extracted = true;
      }
    } catch (err) {
      console.warn('[extract] 7-Zip extraction failed, falling back:', err.message);
      await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      await fs.promises.mkdir(stagingDir, { recursive: true });
    }
  }

  // ─── Tier 2: Native OS tar (Lowest OS priority fallback) ─────────────────
  if (!extracted && !isCancelled() && hasTar) {
    try {
      console.log(`[extract] Attempting native tar fallback for ${moduleId}...`);
      const stopTicker = startProgressTicker(15, 94);
      try {
        await new Promise((resolve, reject) => {
          const child = spawn(tarExe, ['-xf', zipPath, '-C', stagingDir], { windowsHide: true });
          if (_activeInstall) _activeInstall.child = child;
          throttleChildPriority(child);

          child.on('close', (code) => {
            if (isCancelled()) return resolve();
            if (code === 0 || code === 1) resolve();
            else reject(new Error(`tar extraction exited with code ${code}`));
          });
          child.on('error', reject);
        });
      } finally {
        stopTicker();
      }

      if (!isCancelled()) {
        const stagedEntries = await fs.promises.readdir(stagingDir).catch(() => []);
        if (stagedEntries.length > 0) extracted = true;
      }
    } catch (err) {
      console.warn('[extract] Native tar extraction failed:', err.message);
      await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      await fs.promises.mkdir(stagingDir, { recursive: true });
    }
  }

  // ─── Tier 3: PowerShell Expand-Archive (Windows fallback) ─────────────────
  if (!extracted && !isCancelled() && IS_WIN) {
    try {
      console.log(`[extract] Attempting PowerShell Expand-Archive fallback for ${moduleId}...`);
      const stopTicker = startProgressTicker(20, 92);
      try {
        await new Promise((resolve, reject) => {
          const psArgs = [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy', 'Bypass',
            '-Command',
            `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${stagingDir.replace(/'/g, "''")}' -Force`
          ];
          const child = spawn('powershell.exe', psArgs, { windowsHide: true });
          if (_activeInstall) _activeInstall.child = child;
          throttleChildPriority(child);

          child.on('close', (code) => {
            if (isCancelled()) return resolve();
            if (code === 0) resolve();
            else reject(new Error(`PowerShell Expand-Archive failed with code ${code}`));
          });
          child.on('error', reject);
        });
      } finally {
        stopTicker();
      }

      if (!isCancelled()) {
        const stagedEntries = await fs.promises.readdir(stagingDir).catch(() => []);
        if (stagedEntries.length > 0) extracted = true;
      }
    } catch (err) {
      console.warn('[extract] PowerShell Expand-Archive fallback failed:', err.message);
      await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      await fs.promises.mkdir(stagingDir, { recursive: true });
    }
  }

  // ─── Tier 4: Paced AdmZip worker (Last-resort fallback) ──────────────────
  if (!extracted && !isCancelled()) {
    const { Worker } = require('worker_threads');

    let admZipPath;
    try {
      admZipPath = require.resolve('adm-zip');
    } catch (_) {
      admZipPath = path.join(__dirname, '..', 'node_modules', 'adm-zip', 'adm-zip.js');
    }
    if (admZipPath && admZipPath.includes('app.asar') && !admZipPath.includes('app.asar.unpacked')) {
      const unpackedCandidate = admZipPath.replace('app.asar', 'app.asar.unpacked');
      if (fs.existsSync(unpackedCandidate)) {
        admZipPath = unpackedCandidate;
      }
    }

    const workerCode = `
      const { workerData, parentPort } = require('worker_threads');
      const AdmZip = require(workerData.admZipPath);
      const yieldMs = (ms) => new Promise(r => setTimeout(r, ms));
      const SCAN_SENSITIVE_RE = /\\.(exe|dll|pyd|so|sys|ocx|scr|bat|cmd|ps1|vbs|msi)$/i;

      (async () => {
        try {
          parentPort.postMessage({ type: 'progress', percent: 5 });
          const zip = new AdmZip(workerData.zipPath);
          const entries = zip.getEntries();
          const total = entries.length;
          parentPort.postMessage({ type: 'progress', percent: 6 });

          let lastSent = 0;
          let batchCount = 0;
          let batchBytes = 0;

          for (let i = 0; i < total; i++) {
            const entry = entries[i];
            if (!entry.isDirectory) {
              zip.extractEntryTo(entry, workerData.stagingDir, true, true);
              const entryBytes = entry.header && entry.header.size ? entry.header.size : 0;
              batchCount++;
              batchBytes += entryBytes;

              if (SCAN_SENSITIVE_RE.test(entry.entryName || '')) {
                batchCount = 0;
                batchBytes = 0;
                await yieldMs(18);
              } else if (entryBytes > 10 * 1024 * 1024) {
                batchCount = 0;
                batchBytes = 0;
                await yieldMs(25);
              } else if (batchCount >= 8 || batchBytes >= 1.5 * 1024 * 1024) {
                batchCount = 0;
                batchBytes = 0;
                await yieldMs(12);
              }
            }

            const now = Date.now();
            if (now - lastSent >= 150 || i === total - 1) {
              lastSent = now;
              const pct = Math.min(95, Math.max(6, Math.floor(((i + 1) / Math.max(1, total)) * 95)));
              parentPort.postMessage({ type: 'progress', percent: pct });
            }
          }

          parentPort.postMessage({ ok: true });
        } catch (err) {
          parentPort.postMessage({ ok: false, error: err.message });
        }
      })();
    `;

    try {
      await new Promise((resolve, reject) => {
        const worker = new Worker(workerCode, {
          eval: true,
          workerData: { zipPath, stagingDir, admZipPath },
        });
        if (_activeInstall) _activeInstall.child = worker;

        let settled = false;
        const settle = (fn, val) => {
          if (!settled) {
            settled = true;
            if (stallTimer) { clearInterval(stallTimer); stallTimer = null; }
            fn(val);
          }
        };

        let lastActivity = Date.now();
        let stallTimer = setInterval(() => {
          if (Date.now() - lastActivity > 120000) {
            console.warn('[extract] AdmZip worker stalled for 120s, terminating...');
            try { worker.terminate(); } catch (_) {}
            settle(reject, new Error('AdmZip worker stalled'));
          }
        }, 5000);

        worker.on('message', (msg) => {
          lastActivity = Date.now();
          if (isCancelled()) { if (stallTimer) clearInterval(stallTimer); settle(resolve, undefined); return; }
          if (msg.type === 'progress') {
            onProgress(msg.percent, 'Installing module files…');
          } else if (msg.ok) {
            settle(resolve, undefined);
          } else {
            settle(reject, new Error(msg.error || 'AdmZip extraction failed'));
          }
        });

        worker.on('error', (err) => settle(reject, err));
        worker.on('exit', (code) => {
          if (isCancelled()) settle(resolve, undefined);
          else if (code !== 0) settle(reject, new Error(`AdmZip worker stopped with code ${code}`));
          else settle(resolve, undefined);
        });
      });

      if (!isCancelled()) {
        const stagedEntries = await fs.promises.readdir(stagingDir).catch(() => []);
        if (stagedEntries.length > 0) extracted = true;
      }
    } catch (err) {
      console.warn('[extract] Paced AdmZip fallback failed:', err.message);
    }
  }

  if (isCancelled()) {
    await cleanupStaging();
    return;
  }

  if (!extracted) {
    await cleanupStaging();
    throw new Error(`Failed to extract module "${moduleId}".`);
  }

  // ─── ATOMIC MOVE FROM STAGING TO ENGINES DIR ──────────────────────────────
  onProgress(96, 'Finalizing module files…');
  try {
    const entries = await fs.promises.readdir(stagingDir);
    for (const name of entries) {
      const srcPath  = path.join(stagingDir, name);
      const destPath = path.join(enginesDir, name);
      if (fs.existsSync(destPath)) {
        await fs.promises.rm(destPath, { recursive: true, force: true });
      }
      await fs.promises.rename(srcPath, destPath);
    }
  } finally {
    await cleanupStaging();
  }

  if (isCancelled()) return;

  // ─── MANDATORY VERIFICATION GATE ──────────────────────────────────────────
  onProgress(98, 'Verifying installation…');

  // Multi-pass verification with brief NTFS cache settle
  let isInstalled = _isModuleInstalled(moduleId);
  for (let attempt = 1; !isInstalled && attempt <= 3; attempt++) {
    await new Promise((r) => setTimeout(r, attempt * 250));
    isInstalled = _isModuleInstalled(moduleId);
  }

  if (!isInstalled) {
    throw new Error(`Engine verification failed: executables for module "${moduleId}" were not found after extraction.`);
  }

  onProgress(99, 'Configuring module links…');

  // Compatibility links / junctions (safe cleanup & recreate)
  for (const eng of expectedEngines) {
    const sourceEngPath = path.join(enginesDir, eng);
    const nestedModPath = path.join(enginesDir, moduleId, eng);
    const modDirPath    = path.join(enginesDir, moduleId);

    try {
      if (fs.existsSync(sourceEngPath)) {
        fs.mkdirSync(modDirPath, { recursive: true });
        if (IS_WIN && !fs.existsSync(nestedModPath)) {
          try { fs.symlinkSync(sourceEngPath, nestedModPath, 'junction'); } catch (_) {}
        }
      } else if (fs.existsSync(nestedModPath)) {
        if (IS_WIN && !fs.existsSync(sourceEngPath)) {
          try { fs.symlinkSync(nestedModPath, sourceEngPath, 'junction'); } catch (_) {}
        }
      }
    } catch (_) {}
  }
}

/** Show a themed ToolCEO desktop notification banner (replaces white OS toast). */
function showDesktopBanner({ title = 'ToolCEO', body = '', type = '', duration = 5000 } = {}) {
  try {
    const payload = {
      title: String(title || 'ToolCEO'),
      body: String(body || ''),
      type: String(type || ''),
      duration: Number(duration) || 5000,
    };

    if (notifyBannerWindow && !notifyBannerWindow.isDestroyed()) {
      notifyBannerWindow.webContents.send('notify-banner:update', payload);
      notifyBannerWindow.showInactive();
      return;
    }

    const winWidth = 416;
    const winHeight = 110;
    let posX;
    let posY;
    try {
      const display = screen.getPrimaryDisplay();
      const area = display.workArea;
      posX = area.x + area.width - winWidth - 18;
      posY = area.y + area.height - winHeight - 18;
    } catch (_) {
      posX = undefined;
      posY = undefined;
    }

    notifyBannerWindow = new BrowserWindow({
      x: posX,
      y: posY,
      width: winWidth,
      height: winHeight,
      resizable: false,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      hasShadow: false,
      focusable: false,
      show: false,
      icon: resolveAppIconPath(),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    notifyBannerWindow.loadFile(
      path.join(__dirname, '..', 'frontend', 'notify-banner.html'),
      {
        query: {
          title: payload.title,
          body: payload.body,
          type: payload.type,
          duration: String(payload.duration),
        },
      }
    );

    notifyBannerWindow.once('ready-to-show', () => {
      if (notifyBannerWindow && !notifyBannerWindow.isDestroyed()) {
        notifyBannerWindow.showInactive();
      }
    });

    notifyBannerWindow.on('closed', () => {
      notifyBannerWindow = null;
    });
  } catch (_) {
    if (Notification.isSupported()) {
      new Notification({ title, body, icon: resolveAppIconPath() }).show();
    }
  }
}

/** Send a themed desktop notification banner only when the main window is minimized or hidden (no window open on screen). */
function _notify(title, body, type = '') {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const isWindowOpen = mainWindow.isVisible() && !mainWindow.isMinimized();
      if (isWindowOpen) {
        // App window (normal/restored or maximized) is open on screen — in-app notifications handle messaging
        return;
      }
    }
    showDesktopBanner({ title, body, type });
  } catch (_) { /* ignore */ }
}

/**
 * Update speed samples and compute bytes-per-second over a rolling 2-second window.
 * Returns { speedBps, etaSeconds }.
 */
function _calcSpeed(samples, received, total) {
  const now = Date.now();
  samples.push({ time: now, bytes: received });
  // Keep only last 2 seconds
  const cutoff = now - 2000;
  while (samples.length > 1 && samples[0].time < cutoff) samples.shift();

  let speedBps = 0;
  if (samples.length >= 2) {
    const oldest  = samples[0];
    const newest  = samples[samples.length - 1];
    const dt      = (newest.time - oldest.time) / 1000;
    const db      = newest.bytes - oldest.bytes;
    speedBps      = dt > 0 ? db / dt : 0;
  }

  const remaining   = total > 0 ? total - received : 0;
  const etaSeconds  = speedBps > 0 && remaining > 0 ? Math.ceil(remaining / speedBps) : 0;
  return { speedBps, etaSeconds };
}

/** Follow HTTP redirects and resolve to the final response. */
function _httpsGetFollow(url, headers, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
        res.resume();
        resolve(_httpsGetFollow(res.headers.location, headers, redirectsLeft - 1));
        return;
      }
      resolve({ res, req });
    });
    req.on('error', reject);
  });
}

/** Verify actual internet/server reachability using a lightweight HEAD request. */
function _checkInternetConnection(targetUrl, timeoutMs = 4000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };
    try {
      const req = https.request(
        targetUrl,
        { method: 'HEAD', headers: { 'User-Agent': 'ToolCEO/1.0' }, timeout: timeoutMs },
        (res) => {
          res.resume();
          finish(true);
        }
      );
      req.on('timeout', () => {
        try { req.destroy(); } catch (_) {}
        finish(false);
      });
      req.on('error', () => finish(false));
      req.end();
    } catch (_) {
      finish(false);
    }
  });
}

/** Poll for real internet restoration while a download is paused. */
function _startReconnectMonitor(moduleId, downloadUrl) {
  if (!_activeDownload) return;
  if (_activeDownload.reconnectTimer) {
    clearInterval(_activeDownload.reconnectTimer);
    _activeDownload.reconnectTimer = null;
  }
  let checking = false;
  _activeDownload.reconnectTimer = setInterval(async () => {
    if (!_activeDownload || !_activeDownload.paused || _activeDownload.cancelled) {
      if (_activeDownload && _activeDownload.reconnectTimer) {
        clearInterval(_activeDownload.reconnectTimer);
        _activeDownload.reconnectTimer = null;
      }
      return;
    }
    if (checking || !net.isOnline()) return;
    checking = true;
    const online = await _checkInternetConnection(downloadUrl);
    checking = false;
    if (!online || !_activeDownload || !_activeDownload.paused || _activeDownload.cancelled) return;
    if (_activeDownload.reconnectTimer) {
      clearInterval(_activeDownload.reconnectTimer);
      _activeDownload.reconnectTimer = null;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('module-download-error', { moduleId, reason: 'connection-restored' });
    }
  }, 5000);
}

// ─── APP READY ────────────────────────────────────────────────────────────────

if (!app.isPackaged) {
  app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
  app.commandLine.appendSwitch('disable-http-cache');
}

app.whenReady().then(async () => {
  try { require('qrcode'); } catch (_) {}
  startSabrBridgeServer().catch((err) => {
    console.warn('[Downloader] Failed to start SABR bridge server:', err?.message || err);
  });
  ipcMain.handle('downloader:sabr-bridge-url', async () => {
    return getSabrBridgeUrl() || await startSabrBridgeServer().catch(() => '');
  });
  ipcMain.handle('get-network-ips', () => _getPhoneTransferNetworkInterfaces());
  ipcMain.handle('phone-transfer:is-installed', () => isPhoneTransferInstalled());
  ipcMain.handle('phone-transfer:check-gateway', (_event, sessionId) => ensurePhoneTransferGateway(sessionId));
  ipcMain.handle('phone-transfer:get-status', () => getPhoneTransferFeatureStatus());
  ipcMain.handle('phone-transfer:download', () => downloadPhoneTransferFeature());
  ipcMain.handle('phone-transfer:cancel-download', () => {
    if (!phoneTransferDownload) return { ok: false, reason: 'not-active' };
    phoneTransferDownload.cancelled = true;
    try { phoneTransferDownload.req?.destroy(new Error('Download cancelled.')); } catch (_) {}
    try { phoneTransferDownload.res?.destroy(new Error('Download cancelled.')); } catch (_) {}
    try { phoneTransferDownload.output?.destroy(new Error('Download cancelled.')); } catch (_) {}
    return { ok: true };
  });
  ipcMain.handle('phone-transfer:install', () => installPhoneTransferFeature());
  ipcMain.handle('phone-transfer:request-firewall', () => runElevatedPhoneTransferHelper('install'));
  ipcMain.handle('phone-transfer:remove-firewall', () => runElevatedPhoneTransferHelper('remove'));
  ipcMain.handle('phone-transfer:uninstall', async () => {
    if (isPhoneTransferInstalled()) {
      const result = await runElevatedPhoneTransferHelper('remove');
      if (!result.ok) return result;
    } else stopPhoneTransferHost();
    try { fs.rmSync(_phoneTransferPaths().dir, { recursive: true, force: true }); }
    catch (err) { return { ok: false, error: err.message }; }
    return { ok: true, status: getPhoneTransferFeatureStatus() };
  });

  ipcMain.on('get-app-version', (event) => {
    event.returnValue = app.getVersion();
  });

  ipcMain.handle('long-screenshot:start', () => {
    openLongScreenshotControls();
    return { ok: true };
  });

  ipcMain.handle('long-screenshot:capture-screen', async () => {
    const captureWindow = longScreenshotWindow;
    if (!captureWindow || captureWindow.isDestroyed()) {
      return { ok: false, error: 'Capture controls are closed.' };
    }

    // Lock the full screen from the moment Capture is clicked so only the Long Screen Shot dock works.
    enableLongScreenshotShield();

    const shouldHide = !(IS_WIN || IS_MAC);
    if (shouldHide) {
      captureWindow.hide();
      hideLongScreenshotShield();
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
    try {
      const captured = await capturePrimaryScreenDataUrl();
      if (!captured?.ok) {
        destroyLongScreenshotShield();
      }
      return captured;
    } catch (error) {
      destroyLongScreenshotShield();
      return { ok: false, error: error.message || 'The screen could not be captured.' };
    } finally {
      if (shouldHide && longScreenshotWindow && !longScreenshotWindow.isDestroyed()) {
        setTimeout(() => {
          showLongScreenshotShield();
          if (longScreenshotWindow && !longScreenshotWindow.isDestroyed()) longScreenshotWindow.showInactive();
        }, 80);
      }
    }
  });

  ipcMain.handle('long-screenshot:scroll-and-capture', async (_event, options = {}) => {
    const captureWindow = longScreenshotWindow;
    if (!captureWindow || captureWindow.isDestroyed()) {
      return { ok: false, error: 'Capture controls are closed.' };
    }

    longScreenshotWaitAborted = false;
    try {
      // Briefly allow mouse events through the shield so the hardware wheel event reaches the target window.
      setLongScreenshotShieldPassthrough(true);
      if (longScreenshotShieldWindows.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      let scrolled = false;
      try {
        scrolled = await sendLongScreenshotScrollDown(options?.notches);
      } finally {
        setLongScreenshotShieldPassthrough(false);
        if (longScreenshotWindow && !longScreenshotWindow.isDestroyed()) {
          longScreenshotWindow.setAlwaysOnTop(true, 'screen-saver');
          longScreenshotWindow.moveTop();
        }
      }

      const waitForLoad = options?.waitForLoad !== false;
      const captured = (scrolled && waitForLoad)
        ? await captureSettledPrimaryScreenDataUrl({
            initialDelayMs: 360,
            maxWaitMs: Number(options?.maxWaitMs) || 4200,
            pollIntervalMs: 240,
          })
        : await (async () => {
            await new Promise((resolve) => setTimeout(resolve, scrolled ? 440 : 180));
            return capturePrimaryScreenDataUrl();
          })();

      return { ...captured, scrolled, dockRect: null };
    } catch (error) {
      return { ok: false, error: error.message || 'The screen could not be captured.' };
    }
  });

  ipcMain.handle('long-screenshot:abort-wait', () => {
    longScreenshotWaitAborted = true;
    return { ok: true };
  });

  ipcMain.handle('long-screenshot:resize', (_event, { width, height } = {}) => {
    const captureWindow = longScreenshotWindow;
    if (!captureWindow || captureWindow.isDestroyed()) return { ok: false };
    const area = screen.getPrimaryDisplay().workArea;
    const margin = Math.round(Math.max(10, Math.min(20, area.width * 0.01)));
    const topOffset = Math.round(Math.max(84, Math.min(260, area.height * 0.14)));
    const maxSafeH = Math.max(220, Math.round(area.height * 0.36));
    const nextW = Math.max(260, Math.min(area.width - margin * 2, Math.round(Number(width) || 320)));
    const nextH = Math.max(58, Math.min(maxSafeH, Math.round(Number(height) || 62)));
    const nextX = area.x + area.width - nextW - margin;
    const nextY = Math.min(area.y + area.height - nextH - margin, area.y + topOffset);
    captureWindow.setBounds({ x: nextX, y: nextY, width: nextW, height: nextH });
    return { ok: true };
  });

  ipcMain.handle('long-screenshot:copy', (_event, base64Data) => {
    if (typeof base64Data !== 'string' || !base64Data.length) {
      return { ok: false, error: 'No screenshot image was created.' };
    }
    try {
      const image = nativeImage.createFromDataURL(base64Data);
      if (image.isEmpty()) return { ok: false, error: 'Could not copy image.' };
      clipboard.writeImage(image);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message || 'Could not copy image.' };
    }
  });

  ipcMain.handle('long-screenshot:finish', async (_event, base64Data) => {
    if (typeof base64Data !== 'string' || !base64Data.length) {
      closeLongScreenshotControls(true);
      return { ok: false, error: 'No screenshot image was created.' };
    }
    const defaultPath = path.join(
      app.getPath('pictures'),
      `ToolCEO_Long_Screen_Shot_${new Date().toISOString().replace(/[:.]/g, '-')}.png`
    );
    // Hide the screen shield before opening the native Save dialog so the dialog is interactive.
    hideLongScreenshotShield();
    const result = await dialog.showSaveDialog({
      title: 'Save Long Screen Shot',
      defaultPath,
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    });
    if (result.canceled || !result.filePath) {
      showLongScreenshotShield();
      return { ok: false, canceled: true };
    }
    try {
      const cleanBase64 = base64Data.replace(/^data:image\/png;base64,/, '');
      const pngBuffer = Buffer.from(cleanBase64, 'base64');
      fs.writeFileSync(result.filePath, pngBuffer);

      try {
        const recordPayload = {
          original_filename: 'Long Screen Shot',
          input_format: 'Screen',
          output_filename: path.basename(result.filePath),
          output_format: 'PNG',
          output_path: result.filePath,
          file_size_bytes: pngBuffer.length,
          category: 'custom',
          status: 'success',
        };
        const record = historyDb.addConversion(recordPayload);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('conversion-recorded', {
            ...recordPayload,
            id: record?.id,
            converted_at: new Date().toISOString(),
          });
        }
      } catch (dbErr) {
        console.error('[long-screenshot] Failed to record recent conversion:', dbErr);
      }

      closeLongScreenshotControls(true);
      return { ok: true, filePath: result.filePath };
    } catch (error) {
      closeLongScreenshotControls(true);
      return { ok: false, error: error.message || 'Could not save the screenshot.' };
    }
  });

  ipcMain.handle('long-screenshot:cancel', () => {
    closeLongScreenshotControls(true);
    return { ok: true };
  });

  if (IS_WIN) {
    app.setAppUserModelId(APP_USER_MODEL_ID);
    syncWindowsStartMenuShortcut();
  }
  // ── Pre-warm qrcode module so first 'generate-qr-code' IPC call ───────────
  // ── is instant (cold require does disk I/O + V8 compile on first open) ──────
  try { require('qrcode'); } catch (_) {}

  // ── Initialize SQLite History Database ─────────────────────────────────────
  try {
    historyDb.initDatabase(app);
    if (!app.isPackaged && (process.env.TOOLCEO_CLEAN_ON_START === '1' || process.env.TOOLCEO_RESET_MODULES_ON_START === '1')) {
      try {
        historyDb.clearAllConversions();
        console.log('[ToolCEO] ✓ Conversion history cleared on start.');
      } catch (err) {
        console.warn('[ToolCEO] Could not clear history on start:', err.message);
      }
    }
  } catch (err) {
    console.error('[database] Failed to initialize history DB:', err);
  }

  // ── IPC: History Database handlers ─────────────────────────────────────────
  ipcMain.handle('db:add-conversion', (_event, data) => {
    const res = historyDb.addConversion(data);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('conversion-recorded', {
        ...data,
        id: res.id,
        converted_at: new Date().toISOString()
      });
    }
    return res;
  });

  ipcMain.handle('db:get-all-conversions', () => {
    const items = historyDb.getAllConversions();
    return items.map((item) => {
      const outPath = item.output_path || '';
      const outName = (item.output_filename || '').toLowerCase();
      if (outPath.toLowerCase().endsWith('.zip') || outName.endsWith('.zip')) {
        try {
          if (outPath && fs.existsSync(outPath)) {
            const zip = new AdmZip(outPath);
            const entries = zip.getEntries().filter((e) => !e.isDirectory && !e.entryName.startsWith('__MACOSX') && !e.entryName.startsWith('.'));
            if (entries.length > 0) {
              const extCounts = {};
              for (const entry of entries) {
                const ext = path.extname(entry.entryName).replace('.', '').toLowerCase();
                if (ext) extCounts[ext] = (extCounts[ext] || 0) + 1;
              }
              const sortedExts = Object.keys(extCounts).sort((a, b) => extCounts[b] - extCounts[a]);
              if (sortedExts[0]) {
                return {
                  ...item,
                  zip_inner_format: sortedExts[0].toUpperCase(),
                  zip_file_count: entries.length,
                };
              }
            }
          }
        } catch (_) {}
      }
      return item;
    });
  });

  ipcMain.handle('db:delete-conversion', (_event, id) => {
    const res = historyDb.deleteConversion(id);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('conversion-deleted', id);
    }
    return res;
  });

  ipcMain.handle('db:clear-all', () => {
    const res = historyDb.clearAllConversions();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('conversion-history-cleared');
    }
    return res;
  });

  ipcMain.handle('db:check-file-exists', (_event, filePath) => {
    if (!filePath || typeof filePath !== 'string') return false;
    return fs.existsSync(filePath);
  });

  // ── IPC: Shell / OS helpers for Recent page ────────────────────────────────
  ipcMain.handle('shell:openPath', async (_event, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: 'File not found' };
    const err = await shell.openPath(filePath);
    return { ok: !err, error: err || null };
  });

  ipcMain.handle('shell:openExternal', async (_event, url) => {
    if (!url || typeof url !== 'string') return false;
    try {
      await shell.openExternal(url);
      return true;
    } catch (err) {
      console.warn('[main] openExternal failed:', err.message);
      return false;
    }
  });

  ipcMain.handle('shell:showItemInFolder', (_event, filePath) => {
    if (!filePath) return false;
    try {
      if (fs.existsSync(filePath)) {
        shell.showItemInFolder(filePath);
        return true;
      }
      const dir = path.dirname(filePath);
      if (fs.existsSync(dir)) {
        shell.openPath(dir);
        return true;
      }
    } catch (err) {
      console.warn('[main] showItemInFolder failed:', err.message);
    }
    return false;
  });

  ipcMain.handle('shell:getFileIcon', async (_event, filePath) => {
    if (!filePath) return null;
    try {
      // If file exists, get its actual icon
      if (fs.existsSync(filePath)) {
        const icon = await app.getFileIcon(filePath, { size: 'large' });
        return icon ? icon.toDataURL() : null;
      }
      // If file doesn't exist on disk, fallback to checking if we can get icon for its extension
      const ext = path.extname(filePath);
      if (ext) {
        // Try getting icon from a temp stub or standard association
        const tempStub = path.join(app.getPath('temp'), `_tceo_icon_probe${ext}`);
        if (!fs.existsSync(tempStub)) {
          try { fs.writeFileSync(tempStub, ''); } catch (_) {}
        }
        if (fs.existsSync(tempStub)) {
          const icon = await app.getFileIcon(tempStub, { size: 'large' });
          return icon ? icon.toDataURL() : null;
        }
      }
      return null;
    } catch (err) {
      console.warn('[main] Failed to get file icon for:', filePath, err.message);
      return null;
    }
  });

  // ── IPC: Save file to downloads ───────────────────────────────────────────
  ipcMain.handle('save-to-downloads', (_event, filename, base64Data, conversionMeta) => {
    const downloadsDir = app.getPath('downloads');
    let outName = (filename || 'compressed.pdf').trim();
    if (!outName.toLowerCase().endsWith('.pdf')) outName += '.pdf';
    const filePath = path.join(downloadsDir, outName);
    const buf = Buffer.from(base64Data, 'base64');
    fs.writeFileSync(filePath, buf);
    const savedTo = notifySavedFile(filePath);

    if (savedTo && conversionMeta && typeof conversionMeta === 'object') {
      try {
        const actualName = path.basename(savedTo);
        const actualExt  = path.extname(actualName).replace('.', '').toLowerCase();
        const record = historyDb.addConversion({
          original_filename: conversionMeta.original_filename || outName,
          input_format:      conversionMeta.input_format || actualExt,
          output_filename:   actualName,
          output_format:     actualExt,
          output_path:       savedTo,
          file_size_bytes:   buf.length,
          category:          conversionMeta.category || 'document',
          status:            'success',
          error_message:     null,
        });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('conversion-recorded', {
            id: record.id,
            original_filename: conversionMeta.original_filename || outName,
            input_format:      conversionMeta.input_format || actualExt,
            output_filename:   actualName,
            output_format:     actualExt,
            output_path:       savedTo,
            file_size_bytes:   buf.length,
            category:          conversionMeta.category || 'document',
            status:            'success',
            converted_at:      new Date().toISOString(),
          });
        }
      } catch (dbErr) {
        console.warn('[main] Failed to record conversion in history:', dbErr.message);
      }
    }
    return filePath;
  });

  // ── IPC: Silent Guest Media Extractor (Zero Login / Zero Account) ─────────
  const GUEST_PARTITION = 'persist:toolceo_guest';
  const _getGuestCookiesPath = () => path.join(app.getPath('userData'), 'downloader-guest-cookies.txt');

  const _exportGuestCookiesFile = async () => {
    const ses = session.fromPartition(GUEST_PARTITION);
    const cookies = await ses.cookies.get({});
    if (!cookies || cookies.length === 0) return null;
    const lines = ['# Netscape HTTP Cookie File'];
    for (const c of cookies) {
      const domain = c.domain || '';
      const includeSubdomains = domain.startsWith('.') ? 'TRUE' : 'FALSE';
      const pathStr = c.path || '/';
      const secure = c.secure ? 'TRUE' : 'FALSE';
      const expiry = c.expirationDate ? String(Math.floor(c.expirationDate)) : '0';
      if (!c.name) continue;
      lines.push([domain, includeSubdomains, pathStr, secure, expiry, c.name, c.value || ''].join('\t'));
    }
    if (lines.length <= 1) return null;
    const outPath = _getGuestCookiesPath();
    await fs.promises.writeFile(outPath, lines.join('\n') + '\n', 'utf8');
    return outPath;
  };

  const _extractYouTubeVideoId = (rawUrl) => {
    try {
      const u = new URL(String(rawUrl));
      const host = u.hostname.toLowerCase();
      if (host.includes('youtu.be')) {
        return u.pathname.replace(/^\/+/, '').split('/')[0] || null;
      }
      if (host.includes('youtube.com')) {
        if (u.searchParams.get('v')) return u.searchParams.get('v');
        const m = u.pathname.match(/\/(?:shorts|live|embed)\/([^/?#]+)/);
        if (m) return m[1];
      }
    } catch (_) {}
    return null;
  };

  // Lightweight metadata path for instant search results. Stream extraction is
  // intentionally kept separate because loading the player can take several
  // seconds on YouTube, while oEmbed is enough to render the result card.
  ipcMain.handle('downloader:guest-metadata', async (_event, targetUrl) => {
    const videoId = _extractYouTubeVideoId(targetUrl);
    if (!videoId) return { ok: false, error: 'Unsupported URL for guest extraction.' };

    let oembed = null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1200);
    try {
      const response = await fetch(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&format=json`,
        { signal: controller.signal }
      );
      if (response.ok) oembed = await response.json();
    } catch (_) {
      // The thumbnail fallback below still gives the user an instant result.
    } finally {
      clearTimeout(timeout);
    }

    return {
      ok: true,
      url: String(targetUrl),
      title: oembed?.title || 'YouTube Video',
      thumbnail: oembed?.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      duration: 0,
      uploader: oembed?.author_name || '',
      extractor: 'YouTube',
      // Metadata is not a format inventory. Keep the quality control in its
      // skeleton state until the player or yt-dlp returns real formats.
      stream_ready: false,
      video_qualities: [],
      audio_formats: ['mp3', 'm4a', 'flac', 'wav', 'opus', 'aac', 'ogg'],
    };
  });

  ipcMain.handle('downloader:guest-extract', async (_event, targetUrl) => {
    const fastInfo = await extractYouTubeFastInfo(targetUrl).catch(() => null);
    if (fastInfo?.ok && fastInfo.video_qualities?.length) {
      const bridgeUrl = getSabrBridgeUrl() || await startSabrBridgeServer().catch(() => '');
      return {
        ...fastInfo,
        sabr_ready: true,
        sabr_bridge_url: bridgeUrl,
      };
    }
    const sabrCtx = await extractYouTubeSabrContext(targetUrl).catch(() => null);
    if (sabrCtx?.ok) {
      const bridgeUrl = getSabrBridgeUrl() || await startSabrBridgeServer().catch(() => '');
      return {
        ok: true,
        url: sabrCtx.url,
        title: sabrCtx.title,
        thumbnail: sabrCtx.thumbnail,
        duration: sabrCtx.duration,
        uploader: sabrCtx.uploader,
        extractor: 'YouTube',
        video_qualities: sabrCtx.video_qualities,
        audio_formats: sabrCtx.audio_formats,
        sabr_ready: true,
        sabr_bridge_url: bridgeUrl,
      };
    }
    const videoId = _extractYouTubeVideoId(targetUrl);
    if (!videoId) return { ok: false, error: 'Unsupported URL for guest extraction.' };

    const ses = session.fromPartition(GUEST_PARTITION);
    const chromeUA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const capturedStreams = new Map();
    let capturedPot = '';
    let capturedVisitorData = '';

    // Bypass YouTube cookie consent interstitials silently
    try {
      await ses.cookies.set({
        url: 'https://www.youtube.com',
        name: 'SOCS',
        value: 'CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg',
        domain: '.youtube.com',
        path: '/',
        secure: true,
        httpOnly: false,
      });
    } catch (_) {}

    const ITAG_HEIGHT = {
      272: 4320, 571: 4320,
      313: 2160, 315: 2160, 401: 2160, 337: 2160,
      271: 1440, 308: 1440, 400: 1440, 336: 1440,
      137: 1080, 248: 1080, 299: 1080, 303: 1080, 399: 1080, 335: 1080,
      136: 720,  247: 720,  298: 720,  302: 720,  398: 720,  22: 720,
      135: 480,  244: 480,  397: 480,
      134: 360,  243: 360,  396: 360,  18: 360,
    };

    const onBeforeRequest = (details) => {
      try {
        const u = new URL(details.url);
        if (u.hostname.includes('youtube.com') && u.pathname.includes('/youtubei/v1/player')) {
          const raw = details.uploadData?.[0]?.bytes;
          if (raw) {
            const body = JSON.parse(Buffer.from(raw).toString('utf8'));
            const pot = body?.serviceIntegrityDimensions?.poToken;
            const vd = body?.context?.client?.visitorData;
            if (pot && !capturedPot) capturedPot = pot;
            if (vd && !capturedVisitorData) capturedVisitorData = vd;
          }
          return;
        }
        if (u.hostname.includes('googlevideo.com') && u.pathname.includes('videoplayback')) {
          const pot = u.searchParams.get('pot');
          if (pot && !capturedPot) capturedPot = pot;
          const mime = (u.searchParams.get('mime') || '').toLowerCase();
          const itag = u.searchParams.get('itag') || '';
          const sparams = new Set((u.searchParams.get('sparams') || '').split(',').map((s) => s.trim()).filter(Boolean));
          if (mime && itag) {
            if (!sparams.has('range')) u.searchParams.delete('range');
            if (!sparams.has('rn')) u.searchParams.delete('rn');
            if (!sparams.has('rbuf')) u.searchParams.delete('rbuf');
            if (!sparams.has('ump')) u.searchParams.delete('ump');
            if (!sparams.has('srfvp')) u.searchParams.delete('srfvp');
            capturedStreams.set(itag, {
              itag: Number(itag) || 0,
              mime,
              url: u.toString(),
              isVideo: mime.startsWith('video/'),
              isAudio: mime.startsWith('audio/'),
            });
          }
        }
      } catch (_) {}
    };

    ses.webRequest.onBeforeRequest(
      { urls: ['*://*.googlevideo.com/videoplayback*', '*://*.youtube.com/youtubei/v1/player*'] },
      onBeforeRequest
    );

    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 720,
      webPreferences: {
        partition: GUEST_PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        autoplayPolicy: 'no-user-gesture-required',
      },
    });
    win.webContents.setAudioMuted(true);
    win.webContents.setUserAgent(chromeUA);

    try {
      const oembedPromise = fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);

      const readPlayerData = () => win.webContents.executeJavaScript(`
        (() => {
          const mp = document.getElementById('movie_player');
          let pr = (mp && typeof mp.getPlayerResponse === 'function' ? mp.getPlayerResponse() : null)
                || window.ytInitialPlayerResponse
                || (window.ytplayer && window.ytplayer.config && window.ytplayer.config.args && window.ytplayer.config.args.raw_player_response);
          if (!pr && window.ytcfg && typeof window.ytcfg.get === 'function') {
            try {
              const raw = window.ytcfg.get('PLAYER_VARS')?.embedded_player_response;
              if (typeof raw === 'string') pr = JSON.parse(raw);
            } catch (_) {}
          }
          if (!pr || !pr.videoDetails) return null;
          const sd = pr.streamingData || {};
          const thumbs = (pr.videoDetails.thumbnail && pr.videoDetails.thumbnail.thumbnails) || [];
          const bestThumb = thumbs.length ? thumbs[thumbs.length - 1].url : '';
          const mapFmt = (f) => {
            const height = Number(f.height || 0) || Number(String(f.qualityLabel || '').match(/\\d{3,4}/)?.[0] || 0);
            const mimeType = f.mimeType || '';
            return {
              itag: f.itag || 0,
              mimeType,
              height,
              bitrate: f.bitrate || 0,
              url: f.url || '',
              hasAudio: Boolean(f.audioQuality || f.audioSampleRate),
              hasVideo: Boolean(height || mimeType.startsWith('video/')),
            };
          };
          return {
            title: pr.videoDetails.title || 'YouTube Video',
            duration: Number(pr.videoDetails.lengthSeconds || 0),
            uploader: pr.videoDetails.author || '',
            thumbnail: bestThumb,
            formats: [
              ...(sd.formats || []).map(mapFmt),
              ...(sd.adaptiveFormats || []).map(mapFmt),
            ],
          };
        })()
      `).catch(() => null);

      const mergePlayerData = (current, next) => {
        if (!next) return current;
        if (!current) return next;
        const byItag = new Map();
        for (const format of [...(current.formats || []), ...(next.formats || [])]) {
          if (format?.itag) byItag.set(Number(format.itag), format);
        }
        return {
          ...current,
          ...next,
          formats: [...byItag.values()],
        };
      };

      const loadUrlFast = (target, timeoutMs = 9000) => new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          win.webContents.removeListener('dom-ready', finish);
          win.webContents.removeListener('did-fail-load', finish);
          resolve();
        };
        const timer = setTimeout(finish, timeoutMs);
        win.webContents.once('dom-ready', finish);
        win.webContents.once('did-fail-load', finish);
        win.loadURL(target, { userAgent: chromeUA }).catch(finish);
      });

      // Fast path: load lightweight embed player first (~1-2s, no comments/sidebar/Polymer)
      await loadUrlFast(`https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&hl=en`, 7000);

      let playerData = null;
      let qualityNudged = false;
      let lastPlayerRead = 0;
      const embedStart = Date.now();
      const embedDeadline = embedStart + 5000;
      while (Date.now() < embedDeadline) {
        if (!playerData || Date.now() - lastPlayerRead >= 300) {
          const freshPlayerData = await readPlayerData();
          playerData = mergePlayerData(playerData, freshPlayerData);
          lastPlayerRead = Date.now();
        }
        if (playerData && !qualityNudged) {
          qualityNudged = true;
          await win.webContents.executeJavaScript(`
            (() => {
              const mp = document.getElementById('movie_player');
              if (mp && typeof mp.setPlaybackQualityRange === 'function') {
                mp.setPlaybackQualityRange('hd1080', 'highres');
              }
              if (mp && typeof mp.setPlaybackQuality === 'function') {
                mp.setPlaybackQuality('hd1080');
              }
              if (mp && typeof mp.playVideo === 'function') mp.playVideo();
            })()
          `).catch(() => {});
        }
        const hasVid = [...capturedStreams.values()].some((s) => s.isVideo);
        const hasAud = [...capturedStreams.values()].some((s) => s.isAudio);
        const hasEmbedFormats = (playerData?.formats || []).some((f) => f.hasVideo);
        if (hasEmbedFormats && hasVid && hasAud && capturedPot) break;
        if (!hasEmbedFormats && capturedStreams.size === 0 && Date.now() - embedStart >= 2200) break;
        await new Promise((r) => setTimeout(r, 140));
      }

      const embedMaxHeight = Math.max(
        0,
        ...(playerData?.formats || [])
          .filter((f) => f.hasVideo)
          .map((f) => f.height || ITAG_HEIGHT[f.itag] || 0)
      );

      // The embed client can expose only 720p even when the video has higher
      // tiers, or fail for videos with embedding disabled. Reload the watch
      // page in that case and merge its formats with any already-captured data.
      if ((capturedStreams.size === 0 && !capturedPot) || embedMaxHeight <= 720) {
        const embedPlayerData = playerData;
        let watchPlayerData = null;
        let watchNudged = false;
        await loadUrlFast(`https://www.youtube.com/watch?v=${videoId}&hl=en`, 10000);
        const watchStart = Date.now();
        const watchDeadline = watchStart + 6000;
        while (Date.now() < watchDeadline) {
          const freshPlayerData = await readPlayerData();
          watchPlayerData = mergePlayerData(watchPlayerData, freshPlayerData);
          if (watchPlayerData && !watchNudged) {
            watchNudged = true;
            await win.webContents.executeJavaScript(`
              (() => {
                const mp = document.getElementById('movie_player');
                if (mp && typeof mp.setPlaybackQualityRange === 'function') {
                  mp.setPlaybackQualityRange('hd1080', 'highres');
                }
                if (mp && typeof mp.playVideo === 'function') mp.playVideo();
              })()
            `).catch(() => {});
          }
          const hasVid = [...capturedStreams.values()].some((s) => s.isVideo);
          const hasAud = [...capturedStreams.values()].some((s) => s.isAudio);
          const hasWatchFormats = (watchPlayerData?.formats || []).some((f) => f.hasVideo);
          if (hasWatchFormats && hasVid && hasAud && capturedPot) break;
          if (hasWatchFormats && (capturedPot || (hasVid && hasAud)) && Date.now() - watchStart >= 1800) break;
          await new Promise((r) => setTimeout(r, 150));
        }
        playerData = mergePlayerData(embedPlayerData, watchPlayerData);
      }

      if (!playerData) {
        const oe = await oembedPromise;
        if (oe) {
          playerData = {
            title: oe.title || 'YouTube Video',
            duration: 0,
            uploader: oe.author_name || '',
            thumbnail: oe.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            formats: [],
          };
        }
      }

      if (!playerData) {
        return { ok: false, error: 'Could not load video metadata.' };
      }

      const fmtByItag = new Map();
      for (const f of playerData.formats || []) {
        if (f.itag) fmtByItag.set(Number(f.itag), f);
      }

      const videoStreams = [];
      const audioStreams = [];

      // Prefer live captured URLs (already contain solved sig + poToken)
      for (const cap of capturedStreams.values()) {
        const meta = fmtByItag.get(cap.itag) || {};
        const height = meta.height || ITAG_HEIGHT[cap.itag] || 0;
        if (cap.isVideo) {
          videoStreams.push({
            itag: cap.itag,
            url: cap.url,
            height,
            mime: cap.mime,
            bitrate: meta.bitrate || 0,
          });
        } else if (cap.isAudio) {
          audioStreams.push({
            itag: cap.itag,
            url: cap.url,
            mime: cap.mime,
            bitrate: meta.bitrate || 0,
          });
        }
      }

      // Also include any direct unencrypted URLs from streamingData (adaptive + progressive)
      for (const f of playerData.formats || []) {
        if (!f.url) continue;
        const mime = (f.mimeType || '').split(';')[0].trim().toLowerCase();
        if (f.hasVideo && !videoStreams.some((v) => v.itag === f.itag)) {
          videoStreams.push({
            itag: f.itag,
            url: f.url,
            height: f.height || ITAG_HEIGHT[f.itag] || 0,
            mime,
            bitrate: f.bitrate || 0,
            hasAudio: Boolean(f.hasAudio),
          });
        } else if (!f.hasVideo && f.hasAudio && !audioStreams.some((a) => a.itag === f.itag)) {
          audioStreams.push({ itag: f.itag, url: f.url, mime, bitrate: f.bitrate || 0 });
        }
      }

      // YouTube can expose more than the familiar 360/480/720/1080 ladder.
      // Preserve every actual height returned by the player, including 240p,
      // 4320p, and codec-specific/source-specific heights.
      const foundHeights = new Set();
      const addHeight = (h) => {
        const height = Math.round(Number(h) || 0);
        if (height > 0) foundHeights.add(height);
      };
      for (const f of playerData.formats || []) {
        if (f.hasVideo) addHeight(f.height || ITAG_HEIGHT[f.itag] || 0);
      }
      for (const v of videoStreams) {
        addHeight(v.height);
      }
      const availableQualities = [...foundHeights].sort((a, b) => b - a).map(String);
      const cookiesFile = await _exportGuestCookiesFile().catch(() => null);

      if (
        videoStreams.length === 0 &&
        audioStreams.length === 0 &&
        availableQualities.length === 0 &&
        !capturedPot &&
        !cookiesFile
      ) {
        return { ok: false, error: 'No playable streams found for this video.' };
      }

      return {
        ok: true,
        url: String(targetUrl),
        title: playerData.title,
        thumbnail: playerData.thumbnail,
        duration: playerData.duration,
        uploader: playerData.uploader,
        extractor: 'YouTube',
        video_qualities: availableQualities,
        audio_formats: ['mp3', 'm4a', 'flac', 'wav', 'opus', 'aac', 'ogg'],
        po_token: capturedPot || '',
        visitor_data: capturedVisitorData || '',
        direct_streams: {
          video: videoStreams.sort((a, b) => (b.height - a.height) || (b.bitrate - a.bitrate)),
          audio: audioStreams.sort((a, b) => b.bitrate - a.bitrate),
        },
        cookies_file: cookiesFile,
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Guest extraction failed.' };
    } finally {
      try {
        ses.webRequest.onBeforeRequest({ urls: ['*://*.googlevideo.com/videoplayback*', '*://*.youtube.com/youtubei/v1/player*'] }, null);
      } catch (_) {}
      if (!win.isDestroyed()) win.destroy();
    }
  });

  // ── IPC: Select directory dialog (Windows, macOS, Linux) ─────────────────
  ipcMain.handle('select-directory-dialog', async (_event, options = {}) => {
    const downloadsDir = app.getPath('downloads');
    const defaultPath = options.defaultPath || downloadsDir;
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: options.title || 'Select Folder to Extract Files',
      defaultPath: defaultPath,
      buttonLabel: options.buttonLabel || 'Select Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled || !filePaths || filePaths.length === 0) return null;
    return filePaths[0];
  });

  // ── IPC: Save file via system dialog ──────────────────────────────────────
  // 3rd arg `conversionMeta` is optional — if provided, the conversion is
  // automatically recorded in the SQLite history database after a successful save.
  ipcMain.handle('save-file-dialog', async (_event, filename, base64Data, conversionMeta) => {
    const downloadsDir = app.getPath('downloads');
    let outName = (filename || 'output.pdf').trim();
    const ext = path.extname(outName).replace('.', '').toLowerCase() || 'pdf';

    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Save File',
      defaultPath: path.join(downloadsDir, outName),
      buttonLabel: 'Save',
      filters: [
        { name: `${ext.toUpperCase()} Documents (*.${ext})`, extensions: [ext] },
        { name: 'All Files (*.*)', extensions: ['*'] },
      ],
    });
    if (canceled || !filePath) return null;

    const buffer = Buffer.from(base64Data, 'base64');
    let savedTo = null;
    try {
      fs.writeFileSync(filePath, buffer);
      savedTo = notifySavedFile(filePath);
    } catch (_err) {
      // Try incrementing the filename if the target is locked
      const dir  = path.dirname(filePath);
      const fext = path.extname(filePath);
      const base = path.basename(filePath, fext);
      for (let i = 1; i < 100; i++) {
        const alt = path.join(dir, `${base} (${i})${fext}`);
        try { fs.writeFileSync(alt, buffer); savedTo = notifySavedFile(alt); break; } catch (_) {}
      }
      if (!savedTo) {
        const fallback = path.join(dir, `${base}_${Date.now()}${fext}`);
        fs.writeFileSync(fallback, buffer);
        savedTo = notifySavedFile(fallback);
      }
    }

    // ── Record conversion in history DB if metadata was provided ──────────
    if (savedTo && conversionMeta && typeof conversionMeta === 'object') {
      try {
        const actualName = path.basename(savedTo);
        const actualExt  = path.extname(actualName).replace('.', '').toLowerCase();
        const record = historyDb.addConversion({
          original_filename: conversionMeta.original_filename || outName,
          input_format:      conversionMeta.input_format || actualExt,
          output_filename:   actualName,
          output_format:     actualExt,
          output_path:       savedTo,
          file_size_bytes:   buffer.length,
          category:          conversionMeta.category || 'document',
          status:            'success',
          error_message:     null,
        });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('conversion-recorded', {
            id: record.id,
            original_filename: conversionMeta.original_filename || outName,
            input_format:      conversionMeta.input_format || actualExt,
            output_filename:   actualName,
            output_format:     actualExt,
            output_path:       savedTo,
            file_size_bytes:   buffer.length,
            category:          conversionMeta.category || 'document',
            status:            'success',
            converted_at:      new Date().toISOString(),
          });
        }
      } catch (dbErr) {
        console.warn('[main] Failed to record conversion in history:', dbErr.message);
      }
    }

    return savedTo;
  });

  // ── IPC: Read a local .tceo file and return its bytes to the renderer ─────
  // The renderer cannot use fs directly (contextIsolation:true), so the main
  // process reads the file and transfers the bytes via IPC.
  ipcMain.handle('read-local-file', (_event, filePath) => {
    try {
      const buf = fs.readFileSync(filePath);
      return {
        ok     : true,
        // Transfer as a plain ArrayBuffer — IPC serialises it safely
        buffer : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        name   : path.basename(filePath),
        size   : buf.length,
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // ── IPC: Read clipboard file / image and return bytes to renderer ──────────
  ipcMain.handle('read-clipboard-file', () => {
    try {
      const { clipboard } = require('electron');

      // 1. Check if an image is in clipboard (screenshot or copied image)
      const image = clipboard.readImage();
      if (image && !image.isEmpty()) {
        const pngBuf = image.toPNG();
        return {
          ok: true,
          name: `clipboard_image_${Date.now()}.png`,
          type: 'image/png',
          buffer: pngBuf.buffer.slice(pngBuf.byteOffset, pngBuf.byteOffset + pngBuf.byteLength),
        };
      }

      // 2. Check Windows Explorer copied file (FileNameW)
      if (process.platform === 'win32') {
        const rawBuf = clipboard.readBuffer('FileNameW');
        if (rawBuf && rawBuf.length > 0) {
          const filePath = rawBuf.toString('utf16le').replace(/\0+$/, '').trim();
          if (filePath && fs.existsSync(filePath)) {
            const stats = fs.statSync(filePath);
            if (stats.isFile()) {
              const buf = fs.readFileSync(filePath);
              return {
                ok: true,
                name: path.basename(filePath),
                type: 'application/octet-stream',
                buffer: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
              };
            }
          }
        }
      }

      // 3. Check plain text (copied file path string or file:// URL)
      const text = clipboard.readText();
      if (text) {
        let cleanPath = text.trim().replace(/^file:\/\/\/?/, '');
        if (cleanPath.startsWith('"') && cleanPath.endsWith('"')) {
          cleanPath = cleanPath.slice(1, -1);
        }
        if (cleanPath && fs.existsSync(cleanPath)) {
          const stats = fs.statSync(cleanPath);
          if (stats.isFile()) {
            const buf = fs.readFileSync(cleanPath);
            return {
              ok: true,
              name: path.basename(cleanPath),
              type: 'application/octet-stream',
              buffer: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
            };
          }
        }
      }

      return { ok: false, error: 'No file or image found in clipboard' };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // ── IPC: Generate QR code data URL for mobile transfer ──────────────────────
  ipcMain.handle('generate-qr-code', async (_event, text, options = {}) => {
    try {
      const QRCode = require('qrcode');
      const dataUrl = await QRCode.toDataURL(text, {
        width: options.width || 256,
        margin: options.margin !== undefined ? options.margin : 2,
        color: {
          dark: options.dark || '#000000',
          light: options.light || '#ffffff',
        },
      });
      return { ok: true, dataUrl };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // ── IPC: Get local LAN IP address ───────────────────────────────────────────
  ipcMain.handle('get-network-ip', () => {
    try {
      const interfaces = os.networkInterfaces();
      const preferred = [];
      const fallback = [];

      for (const [name, addrs] of Object.entries(interfaces)) {
        const isVirtual = /vethernet|virtualbox|vmware|hyper-v|wsl|docker|hamachi|tailscale|loopback/i.test(name);
        for (const iface of addrs) {
          if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('169.254.')) {
            if (!isVirtual) {
              preferred.push(iface.address);
            } else {
              fallback.push(iface.address);
            }
          }
        }
      }

      if (preferred.length > 0) return preferred[0];
      if (fallback.length > 0) return fallback[0];
    } catch (_) {}
    return '127.0.0.1';
  });

  // ── IPC: Request Windows Firewall access for mobile transfer ─────────────────
  ipcMain.handle('request-firewall-access', async () => {
    if (!IS_WIN) return { ok: true };
    try {
      const batPath = path.join(__dirname, '..', 'scripts', 'allow-firewall.bat');
      if (fs.existsSync(batPath)) {
        exec(`powershell -Command "Start-Process cmd -ArgumentList '/c \\"${batPath}\\"' -Verb RunAs"`);
        return { ok: true };
      }
      exec(`powershell -Command "Start-Process netsh -ArgumentList 'advfirewall firewall add rule name=\\\"ToolCEO Mobile Transfer\\\" dir=in action=allow protocol=TCP localport=${BACKEND_PORT} profile=any' -Verb RunAs"`);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // ── IPC: Read modules.json — returns dynamic status for all modules ───────
  ipcMain.handle('read-modules-json', () => {
    const modulesPath = _getModulesJsonPath();
    let fileStatuses = {};
    try {
      if (fs.existsSync(modulesPath)) {
        const raw  = fs.readFileSync(modulesPath, 'utf8');
        const data = JSON.parse(raw);
        fileStatuses = Object.fromEntries(
          Object.entries(data.modules || {}).map(([k, v]) => [k, v.status])
        );
      }
    } catch (_) {}

    const allModuleIds = ['office', 'ocr', 'document', 'ebook', 'media', 'downloader'];
    const resolved = {};
    let needsSync = false;

    for (const id of allModuleIds) {
      if (_isModuleInstalled(id)) {
        resolved[id] = 'installed';
      } else if (_isModuleDownloaded(id)) {
        resolved[id] = 'downloaded';
      } else {
        resolved[id] = 'not_downloaded';
      }
      if (fileStatuses[id] !== resolved[id]) {
        needsSync = true;
      }
    }

    if (needsSync) {
      try {
        let data = { modules: {} };
        if (fs.existsSync(modulesPath)) {
          data = JSON.parse(fs.readFileSync(modulesPath, 'utf8'));
        }
        if (!data.modules) data.modules = {};
        for (const [id, st] of Object.entries(resolved)) {
          if (!data.modules[id]) data.modules[id] = {};
          data.modules[id].status = st;
        }
        fs.writeFileSync(modulesPath, JSON.stringify(data, null, 2), 'utf8');
      } catch (_) {}
    }

    return resolved;
  });

  // ── IPC: Write a single module's status back to modules.json ──────────────
  ipcMain.handle('write-modules-json', (_event, moduleId, status) => {
    const ok = _writeModuleStatus(moduleId, status);
    return { ok };
  });

  // ── IPC: Get build info ───────────────────────────────────────────────────
  ipcMain.handle('get-build-info', () => {
    return _getBuildInfo();
  });

  // ── IPC: Start module download (Step 1 of 2: Download only) ───────────────
  ipcMain.handle('start-module-download', async (_event, { moduleId, downloadUrl }) => {
    if (_activeDownload) {
      return { ok: false, reason: 'busy', activeModuleId: _activeDownload.moduleId };
    }
    if (_activeInstall) {
      return { ok: false, reason: 'busy', activeModuleId: _activeInstall.moduleId };
    }
    if (phoneTransferDownload) {
      return { ok: false, reason: 'busy', activeFeatureId: 'phone-transfer' };
    }

    if (!net.isOnline() || !(await _checkInternetConnection(downloadUrl))) {
      _notify('You are currently offline', 'No internet connection.');
      return { ok: false, reason: 'offline' };
    }

    const storageDir = _getModulesStorageDir();
    const finalZipPath = path.join(storageDir, `${moduleId}-module.zip`);
    const partPath = path.join(storageDir, `${moduleId}-module.zip.part`);

    // Clean up any stale partial download before starting a fresh one
    await _safeUnlink(partPath);

    _activeDownload = {
      moduleId,
      downloadUrl,
      tempPath: partPath,
      finalPath: finalZipPath,
      req: null,
      received: 0,
      total: 0,
      paused: false,
      pausedAt: 0,
      speedSamples: [],
      reconnectTimer: null,
      phase: 'downloading',
      cancelled: false,
    };

    let _lastProgressSend = 0;
    const sendProgress = (payload) => {
      const now = Date.now();
      if (now - _lastProgressSend >= 150) {
        _lastProgressSend = now;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('module-download-progress', payload);
        }
      }
    };

    try {
      const { res, req } = await _httpsGetFollow(downloadUrl, { 'User-Agent': 'ToolCEO/1.0' });
      if (res.statusCode >= 400) {
        res.resume();
        throw new Error(`HTTP ${res.statusCode}`);
      }
      _activeDownload.req = req;
      _activeDownload.total = parseInt(res.headers['content-length'] || '0', 10);

      const writeStream = fs.createWriteStream(partPath);

      await new Promise((resolve, reject) => {
        let isResolved = false;
        const cleanup = () => {
          res.removeAllListeners();
          req.removeAllListeners();
        };

        res.on('data', (chunk) => {
          if (!_activeDownload || _activeDownload.cancelled) {
            try { res.destroy(); } catch (_) {}
            try { writeStream.destroy(); } catch (_) {}
            return;
          }
          _activeDownload.received += chunk.length;
          writeStream.write(chunk);

          const { speedBps, etaSeconds } = _calcSpeed(
            _activeDownload.speedSamples,
            _activeDownload.received,
            _activeDownload.total
          );
          const percent = _activeDownload.total > 0
            ? Math.min(99, Math.floor((_activeDownload.received / _activeDownload.total) * 100))
            : 0;

          sendProgress({
            moduleId,
            receivedBytes: _activeDownload.received,
            totalBytes:    _activeDownload.total,
            speedBps,
            etaSeconds,
            percent,
            phase: 'downloading',
          });
        });

        writeStream.on('finish', () => {
          if (!isResolved) {
            isResolved = true;
            cleanup();
            resolve();
          }
        });

        writeStream.on('error', (err) => {
          if (!isResolved) {
            isResolved = true;
            cleanup();
            reject(err);
          }
        });

        res.on('end', () => {
          writeStream.end();
        });

        res.on('error', (err) => {
          try { writeStream.destroy(); } catch (_) {}
          if (!isResolved) {
            isResolved = true;
            cleanup();
            reject(err);
          }
        });

        req.on('error', (err) => {
          try { writeStream.destroy(); } catch (_) {}
          if (!isResolved) {
            isResolved = true;
            cleanup();
            reject(err);
          }
        });
      });

    } catch (err) {
      if (_activeDownload && !_activeDownload.cancelled) {
        _activeDownload.paused = true;
        _activeDownload.pausedAt = _activeDownload.received;
        _notify('Connection lost', 'Download paused. Check your connection.');
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('module-download-error', { moduleId, reason: 'connection-lost', received: _activeDownload.received });
        }
        _startReconnectMonitor(moduleId, downloadUrl);
        return { ok: false, reason: 'connection-lost', paused: true, activeModuleId: moduleId, received: _activeDownload.received };
      }
      return { ok: false, reason: 'network-error', error: err.message };
    }

    if (!_activeDownload || _activeDownload.cancelled) {
      await _safeUnlink(partPath);
      return { ok: false, reason: 'cancelled' };
    }

    // Rename part file to final zip in persistent storage
    try {
      await _safeUnlink(finalZipPath);
      await fs.promises.rename(partPath, finalZipPath);
    } catch (renameErr) {
      console.error('Failed to finalize module archive:', renameErr);
      await _safeUnlink(partPath);
      _activeDownload = null;
      return { ok: false, reason: 'filesystem-error', error: renameErr.message };
    }

    // Update status to downloaded (persisted across app restarts)
    _writeModuleStatus(moduleId, 'downloaded');

    const modName = _getModuleDisplayName(moduleId);
    _notify(`${modName} Downloaded`, `${modName} package downloaded successfully. Starting installation…`);

    _activeDownload = null;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('module-download-complete', { moduleId });
    }

    return { ok: true, status: 'downloaded' };
  });

  // ── IPC: Cancel module download ────────────────────────────────────────────
  ipcMain.handle('cancel-module-download', async () => {
    if (!_activeDownload) return { ok: false };
    _activeDownload.cancelled = true;
    const { req, tempPath, reconnectTimer, moduleId } = _activeDownload;
    if (reconnectTimer) clearInterval(reconnectTimer);
    if (req) { try { req.destroy(); } catch (_) {} }
    await _safeUnlink(tempPath);
    _writeModuleStatus(moduleId, 'not_downloaded');
    _activeDownload = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('module-download-cancelled', { moduleId });
    }
    return { ok: true };
  });

  // ── IPC: Resume module download (after connection-lost) ───────────────────
  ipcMain.handle('resume-module-download', async () => {
    if (!_activeDownload || !_activeDownload.paused) return { ok: false, reason: 'not-paused' };
    if (!net.isOnline()) return { ok: false, reason: 'offline' };

    const { moduleId, downloadUrl, tempPath, finalPath, pausedAt } = _activeDownload;
    if (_activeDownload.reconnectTimer) {
      clearInterval(_activeDownload.reconnectTimer);
      _activeDownload.reconnectTimer = null;
    }
    _activeDownload.paused = false;
    _activeDownload.received = pausedAt;
    _activeDownload.speedSamples = [];

    let _lastProgressSend = 0;
    const sendProgress = (payload) => {
      const now = Date.now();
      if (now - _lastProgressSend >= 150) {
        _lastProgressSend = now;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('module-download-progress', payload);
        }
      }
    };

    try {
      const resumeHeaders = {
        'User-Agent': 'ToolCEO/1.0',
        'Range': `bytes=${pausedAt}-`,
      };
      const { res, req } = await _httpsGetFollow(downloadUrl, resumeHeaders);
      if (res.statusCode >= 400) {
        res.resume();
        throw new Error(`HTTP ${res.statusCode}`);
      }
      _notify('Connection restored', 'Resuming download…');
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('module-download-error', { moduleId, reason: 'resuming' });
      }
      _activeDownload.req = req;
      if (res.statusCode === 200) {
        _activeDownload.received = 0;
        _activeDownload.total = parseInt(res.headers['content-length'] || '0', 10);
      } else {
        _activeDownload.total = pausedAt + parseInt(res.headers['content-length'] || '0', 10);
      }

      const writeFlag = res.statusCode === 206 ? 'a' : 'w';
      const writeStream = fs.createWriteStream(tempPath, { flags: writeFlag });

      await new Promise((resolve, reject) => {
        let isResolved = false;
        const cleanup = () => {
          res.removeAllListeners();
          req.removeAllListeners();
        };

        res.on('data', (chunk) => {
          if (!_activeDownload || _activeDownload.cancelled) {
            try { res.destroy(); } catch (_) {}
            try { writeStream.destroy(); } catch (_) {}
            return;
          }
          _activeDownload.received += chunk.length;
          writeStream.write(chunk);

          const { speedBps, etaSeconds } = _calcSpeed(
            _activeDownload.speedSamples,
            _activeDownload.received,
            _activeDownload.total
          );
          const percent = _activeDownload.total > 0
            ? Math.min(99, Math.floor((_activeDownload.received / _activeDownload.total) * 100))
            : 0;

          sendProgress({ moduleId, receivedBytes: _activeDownload.received, totalBytes: _activeDownload.total, speedBps, etaSeconds, percent, phase: 'downloading' });
        });

        writeStream.on('finish', () => {
          if (!isResolved) {
            isResolved = true;
            cleanup();
            resolve();
          }
        });

        writeStream.on('error', (err) => {
          if (!isResolved) {
            isResolved = true;
            cleanup();
            reject(err);
          }
        });

        res.on('end', () => {
          writeStream.end();
        });

        res.on('error', (err) => {
          try { writeStream.destroy(); } catch (_) {}
          if (!isResolved) {
            isResolved = true;
            cleanup();
            reject(err);
          }
        });

        req.on('error', (err) => {
          try { writeStream.destroy(); } catch (_) {}
          if (!isResolved) {
            isResolved = true;
            cleanup();
            reject(err);
          }
        });
      });

    } catch (err) {
      if (_activeDownload && !_activeDownload.cancelled) {
        _activeDownload.paused = true;
        _activeDownload.pausedAt = _activeDownload.received;
        _notify('Connection lost', 'Download paused again. Check your connection.');
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('module-download-error', { moduleId, reason: 'connection-lost', received: _activeDownload.received });
        }
        _startReconnectMonitor(moduleId, downloadUrl);
      }
      return { ok: false, reason: 'connection-lost', paused: true };
    }

    if (!_activeDownload || _activeDownload.cancelled) {
      await _safeUnlink(tempPath);
      return { ok: false, reason: 'cancelled' };
    }

    try {
      await _safeUnlink(finalPath);
      await fs.promises.rename(tempPath, finalPath);
    } catch (renameErr) {
      console.error('Failed to finalize module archive on resume:', renameErr);
      await _safeUnlink(tempPath);
      _activeDownload = null;
      return { ok: false, reason: 'filesystem-error', error: renameErr.message };
    }

    _writeModuleStatus(moduleId, 'downloaded');

    const modName = _getModuleDisplayName(moduleId);
    _notify(`${modName} Downloaded`, `${modName} package downloaded successfully. Starting installation…`);

    _activeDownload = null;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('module-download-complete', { moduleId });
    }

    return { ok: true, status: 'downloaded' };
  });

  // ── IPC: Start module installation (Step 2 of 2: Install from local zip) ──
  ipcMain.handle('start-module-install', async (_event, { moduleId }) => {
    if (_activeDownload) {
      return { ok: false, reason: 'busy', activeModuleId: _activeDownload.moduleId };
    }
    if (_activeInstall) {
      return { ok: false, reason: 'busy', activeModuleId: _activeInstall.moduleId };
    }
    if (phoneTransferDownload) {
      return { ok: false, reason: 'busy', activeFeatureId: 'phone-transfer' };
    }

    const zipPath = _resolveModuleZip(moduleId);
    if (!fs.existsSync(zipPath)) {
      return { ok: false, reason: 'not-downloaded', error: 'Module zip not found on disk. Please download it first.' };
    }

    _activeInstall = {
      moduleId,
      zipPath,
      child: null,
      cancelled: false,
      percent: 0,
      message: 'Installing module files…',
    };

    const sendInstallProgress = (percent, message) => {
      if (_activeInstall) {
        _activeInstall.percent = percent;
        _activeInstall.message = message;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('module-install-progress', {
          moduleId,
          percent,
          phase: 'installing',
          message: message || 'Installing module files…',
        });
      }
    };

    sendInstallProgress(0, 'Preparing installation…');

    try {
      const enginesDir = _getEnginesDir();
      await fs.promises.mkdir(enginesDir, { recursive: true });
      await _ensureWindowsDefenderExclusion(enginesDir);
      await _extractZip(
        zipPath,
        enginesDir,
        moduleId,
        sendInstallProgress,
        () => _activeInstall && _activeInstall.cancelled
      );
    } catch (err) {
      if (_activeInstall && _activeInstall.cancelled) {
        _activeInstall = null;
        return { ok: false, reason: 'cancelled' };
      }
      console.error('Module install error:', err);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('module-install-error', {
          moduleId,
          reason: 'extraction-failed',
          error: err.message || 'Failed to extract module archive',
        });
      }
      _activeInstall = null;
      return { ok: false, reason: 'extraction-failed', error: err.message };
    }

    if (!_activeInstall || _activeInstall.cancelled) {
      _activeInstall = null;
      return { ok: false, reason: 'cancelled' };
    }

    const modName = _getModuleDisplayName(moduleId);

    // _extractZip already verified the engine binary via its MANDATORY VERIFICATION GATE.
    // No need to re-scan the filesystem here.

    // Explicitly send 100% completion step and yield so renderer receives it
    sendInstallProgress(100, 'Installation complete');
    await new Promise((r) => setTimeout(r, 100));

    // Update status to installed
    _writeModuleStatus(moduleId, 'installed');
    _notify(`${modName} Installed`, `All tools related to the ${modName} are now unlocked and ready to use.`);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('module-install-complete', { moduleId });
    }

    _activeInstall = null;
    return { ok: true, status: 'installed' };
  });

  // ── IPC: Cancel module installation ────────────────────────────────────────
  ipcMain.handle('cancel-module-install', async () => {
    if (!_activeInstall) return { ok: false };
    _activeInstall.cancelled = true;
    const { moduleId, child } = _activeInstall;

    if (child) {
      try {
        if (typeof child.terminate === 'function') {
          child.terminate();
        } else if (IS_WIN && child.pid) {
          spawn('taskkill', ['/pid', child.pid.toString(), '/f', '/t'], { windowsHide: true });
        } else if (typeof child.kill === 'function') {
          child.kill('SIGKILL');
        }
      } catch (_) {}
    }

    // Clean up partial engine files and staging dir without deleting the downloaded archive
    const enginesDir = _getEnginesDir();
    try { fs.rmSync(path.join(enginesDir, '.staging', moduleId), { recursive: true, force: true }); } catch (_) {}
    const MODULE_ENGINE_MAP = {
      ocr: ['tesseract'],
      office: ['libreoffice'],
      document: ['pandoc'],
      ebook: ['calibre'],
      media: ['7zip', 'ffmpeg'],
    };
    const engines = MODULE_ENGINE_MAP[moduleId] || [];
    for (const eng of engines) {
      const engDir = path.join(enginesDir, eng);
      const modEngDir = path.join(enginesDir, moduleId, eng);
      try {
        fs.rmSync(engDir, { recursive: true, force: true });
        fs.rmSync(modEngDir, { recursive: true, force: true });
      } catch (_) {}
    }

    // The downloaded archive in persistent storage is PRESERVED so user can install later
    _writeModuleStatus(moduleId, 'downloaded');
    _activeInstall = null;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('module-install-cancelled', { moduleId });
    }
    return { ok: true };
  });

  // ── IPC: Get active module task (download or install) ──────────────────────
  ipcMain.handle('get-active-module-download', () => {
    if (_activeDownload) {
      return {
        moduleId: _activeDownload.moduleId,
        received: _activeDownload.received,
        total:    _activeDownload.total,
        paused:   _activeDownload.paused,
        phase:    _activeDownload.phase,
        percent:  _activeDownload.total > 0
          ? Math.floor((_activeDownload.received / _activeDownload.total) * 100)
          : 0,
        message:  'Downloading module files…',
      };
    }
    if (_activeInstall) {
      return {
        moduleId: _activeInstall.moduleId,
        received: 0,
        total:    0,
        paused:   false,
        phase:    'installing',
        percent:  _activeInstall.percent || 0,
        message:  _activeInstall.message || 'Installing module files…',
      };
    }
    return null;
  });

  // ── IPC: App Auto-Updater (NomanRafique01/ToolCEO) ─────────────────────────
  _initAutoUpdater();

  ipcMain.handle('updater:get-state', () => _updaterState);

  ipcMain.handle('updater:check', async () => {
    _isSilentUpdateCheck = false;
    if (!app.isPackaged && !fs.existsSync(path.join(__dirname, '..', 'dev-app-update.yml'))) {
      _sendUpdaterEvent({ status: 'not-available', currentVersion: app.getVersion(), availableVersion: null, offline: false, connectionLost: false, error: null });
      return { ok: true, devSkipped: true };
    }
    const online = await _isAppOnline();
    if (!online) {
      const cached = _readUpdaterCache();
      const cachedVer = cached?.availableVersion;
      if (cachedVer && _isNewerVersion(cachedVer, app.getVersion())) {
        _sendUpdaterEvent({ status: 'offline-available', availableVersion: cachedVer, offline: true, connectionLost: false, error: null });
      } else {
        _sendUpdaterEvent({ status: 'offline', availableVersion: null, offline: true, connectionLost: false, error: null });
      }
      return { ok: false, reason: 'offline' };
    }
    try {
      _autoStartDownloadOnAvailable = true;
      await autoUpdater.checkForUpdates();
      return { ok: true };
    } catch (err) {
      _autoStartDownloadOnAvailable = false;
      const msg = _formatUpdaterError(err, 'Unable to check for updates.');
      _sendUpdaterEvent({ status: 'error', error: msg });
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('updater:download', async () => {
    return _startAppUpdateDownload();
  });

  ipcMain.handle('updater:install', () => {
    // Bypass exit-confirmation guard so quitAndInstall launches the setup wizard immediately
    _allowWindowClose = true;
    _exitConfirmed = true;
    if (autoUpdater.installerPath) {
      autoUpdater.quitAndInstall(false, true);
      return { ok: true };
    }
    const cached = _readUpdaterCache();
    if (cached?.downloadedFile && fs.existsSync(cached.downloadedFile)) {
      try {
        const child = spawn(cached.downloadedFile, ['--updated', '--force-run'], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        app.quit();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    autoUpdater.quitAndInstall(false, true);
    return { ok: true };
  });

  // ── IPC: Floating Quick-Launch Square ───────────────────────────────────────
  ipcMain.handle('quick-launch:open', (_event, filePath) => {
    openQuickLaunchWindow(filePath || null);
    return { ok: true };
  });

  ipcMain.handle('quick-launch:close', (event) => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    const target = (senderWin && !senderWin.isDestroyed()) ? senderWin : quickLaunchWindow;
    if (target && !target.isDestroyed()) {
      target.close();
    }
    return { ok: true };
  });

  ipcMain.handle('quick-launch:close-if-open', () => {
    if (quickLaunchWindow && !quickLaunchWindow.isDestroyed()) {
      smoothCloseQuickLaunchWindow(quickLaunchWindow);
    }
    return { ok: true };
  });

  ipcMain.handle('quick-launch:open-tool', (_event, { toolId, filePath } = {}) => {
    if (!toolId) return { ok: false };
    if (!_isBackendProcessAlive()) {
      startBackend();
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
    }
    const deliver = () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('quick-launch:open-tool', { toolId, filePath: filePath || null });
      }
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.webContents.isLoading()) {
        mainWindow.webContents.once('did-finish-load', () => setTimeout(deliver, 250));
      } else {
        deliver();
      }
    }
    if (quickLaunchWindow && !quickLaunchWindow.isDestroyed()) {
      quickLaunchWindow.close();
    }
    return { ok: true };
  });

  ipcMain.handle('quick-launch:open-module', (event, { moduleId, toolLabel } = {}) => {
    if (!moduleId) return { ok: false };
    if (!backendProcess || backendProcess.killed) {
      startBackend();
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
    }
    const deliver = () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('quick-launch:open-module', {
          moduleId,
          toolLabel: toolLabel || null,
        });
      }
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.webContents.isLoading()) {
        mainWindow.webContents.once('did-finish-load', () => setTimeout(deliver, 250));
      } else {
        deliver();
      }
    }
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    const target = (senderWin && !senderWin.isDestroyed()) ? senderWin : quickLaunchWindow;
    if (target && !target.isDestroyed()) {
      smoothCloseQuickLaunchWindow(target);
    }
    return { ok: true };
  });

  ipcMain.handle('quick-launch:ensure-backend', async () => {
    await startBackend();
    return { ok: true };
  });

  ipcMain.handle('quick-launch:pick-pdf', async () => {
    const parentWin = (quickLaunchWindow && !quickLaunchWindow.isDestroyed())
      ? quickLaunchWindow
      : mainWindow;
    const res = await dialog.showOpenDialog(parentWin || undefined, {
      title: 'Select PDF File',
      properties: ['openFile'],
      filters: [{ name: 'PDF Files', extensions: ['pdf'] }],
    });
    if (res.canceled || !res.filePaths?.length) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('quick-launch:pick-pdfs', async () => {
    const parentWin = (quickLaunchWindow && !quickLaunchWindow.isDestroyed())
      ? quickLaunchWindow
      : mainWindow;
    const res = await dialog.showOpenDialog(parentWin || undefined, {
      title: 'Select PDF Files (Ctrl+Click for multiple)',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF Files', extensions: ['pdf'] }],
    });
    if (res.canceled || !res.filePaths?.length) return [];
    return res.filePaths;
  });

  ipcMain.handle('notify-banner:close', () => {
    if (notifyBannerWindow && !notifyBannerWindow.isDestroyed()) {
      notifyBannerWindow.close();
    }
  });

  ipcMain.handle('quick-launch:notify', (_event, { title, body, type, duration }) => {
    try {
      showDesktopBanner({ title, body, type, duration });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  const QUICK_LAUNCH_CATEGORY_MAP = {
    pdf: 'document', docx: 'document', doc: 'document', pptx: 'document', ppt: 'document',
    xlsx: 'document', xls: 'document', odt: 'document', odp: 'document', ods: 'document',
    txt: 'document', rtf: 'document', html: 'document', htm: 'document', md: 'document',
    jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', svg: 'image', bmp: 'image',
    tiff: 'image', tif: 'image', heic: 'image', heif: 'image', gif: 'image', ico: 'image', avif: 'image',
    mp3: 'audio', wav: 'audio', flac: 'audio', aac: 'audio', ogg: 'audio', wma: 'audio', m4a: 'audio', opus: 'audio',
    mp4: 'video', webm: 'video', avi: 'video', mkv: 'video', mov: 'video', flv: 'video', wmv: 'video',
    epub: 'ebook', mobi: 'ebook', azw3: 'ebook', fb2: 'ebook',
    zip: 'archive', rar: 'archive', '7z': 'archive', tar: 'archive', gz: 'archive',
    csv: 'data', json: 'data', xml: 'data', yaml: 'data', yml: 'data', sql: 'data',
  };

  ipcMain.handle('quick-launch:save-output', (_event, { inputFilePath, outputFilename, base64Data }) => {
    try {
      if (!inputFilePath || !outputFilename || !base64Data) {
        return { ok: false, error: 'Missing output save parameters' };
      }
      const targetDir = path.dirname(inputFilePath);
      const ext = path.extname(outputFilename);
      const base = path.basename(outputFilename, ext);
      let destPath = path.join(targetDir, outputFilename);
      let counter = 1;
      while (fs.existsSync(destPath)) {
        destPath = path.join(targetDir, `${base} (${counter})${ext}`);
        counter += 1;
      }
      const buf = Buffer.from(base64Data, 'base64');
      fs.writeFileSync(destPath, buf);

      try {
        const origName = path.basename(inputFilePath);
        const inExt = path.extname(origName).replace('.', '').toLowerCase();
        const actualName = path.basename(destPath);
        const actualExt = path.extname(actualName).replace('.', '').toLowerCase();
        const category = QUICK_LAUNCH_CATEGORY_MAP[inExt] || QUICK_LAUNCH_CATEGORY_MAP[actualExt] || 'document';
        const recordPayload = {
          original_filename: origName,
          input_format: inExt || actualExt,
          output_filename: actualName,
          output_format: actualExt,
          output_path: destPath,
          file_size_bytes: buf.length,
          category,
          status: 'success',
          error_message: null,
        };
        const record = historyDb.addConversion(recordPayload);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('conversion-recorded', {
            ...recordPayload,
            id: record.id,
            converted_at: new Date().toISOString(),
          });
        }
      } catch (dbErr) {
        console.warn('[quick-launch] Failed to record conversion in history:', dbErr.message);
      }

      return { ok: true, savedPath: destPath };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // ── Audio Recorder Wake Lock (keeps recording active if system idles) ────
  let _recorderPowerSaveId = null;

  ipcMain.handle('audio-recorder:enable-wake-lock', () => {
    try {
      if (_recorderPowerSaveId === null || !powerSaveBlocker.isStarted(_recorderPowerSaveId)) {
        _recorderPowerSaveId = powerSaveBlocker.start('prevent-app-suspension');
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.setBackgroundThrottling(false);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('audio-recorder:disable-wake-lock', () => {
    if (_recorderPowerSaveId !== null) {
      try {
        if (powerSaveBlocker.isStarted(_recorderPowerSaveId)) {
          powerSaveBlocker.stop(_recorderPowerSaveId);
        }
      } catch (_) {}
      _recorderPowerSaveId = null;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.webContents.setBackgroundThrottling(true); } catch (_) {}
    }
    return { ok: true };
  });

  // ── Ensure clean modules on fresh install / new build ─────────────────────
  _resetDevelopmentModules();
  _ensureCleanInstallState();

  // ── Load either headless Quick-Launch Square or the main window + backend ──
  if (_pendingQuickConvertFiles.length) {
    // Quick Launch opens standalone without eagerly spawning the Python backend,
    // registry writers, or icon generators (prevents Defender & CPU spikes on launch).
    queueQuickConvertFiles(_pendingQuickConvertFiles);
  } else {
    createWindow();
    // Let the main window paint and appear first before spawning Python backend or running registry/icon sync
    setTimeout(() => { startBackend(); }, 150);
    setTimeout(() => {
      ensureVaultIcons();
      registerFileAssociation();
    }, 4000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// ─── CLEANUP ──────────────────────────────────────────────────────────────────

// Stop backend on every possible close event
app.on('window-all-closed', () => {
  stopPhoneTransferHost();
  stopBackend();
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', () => {
  stopPhoneTransferHost();
  stopBackend();
  try {
    historyDb.closeDatabase();
  } catch (_) {}
});
app.on('will-quit', () => {
  stopPhoneTransferHost();
  stopBackend();
  try {
    historyDb.closeDatabase();
  } catch (_) {}
});

// Handle force close and crash
process.on('exit', () => stopBackend());
process.on('SIGINT', () => { stopBackend(); process.exit(0); });
process.on('SIGTERM', () => { stopBackend(); process.exit(0); });
