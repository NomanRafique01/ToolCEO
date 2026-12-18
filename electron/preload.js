/**
 * electron/preload.js
 *
 * Exposes a minimal, safe API surface to the renderer via contextBridge.
 * All IPC channels are allowlisted here — the renderer cannot access Node directly.
 */

'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('toolceo', {
  // ── File saving ──────────────────────────────────────────────────────────────
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),

  generateQrCode: (text, options) => ipcRenderer.invoke('generate-qr-code', text, options),
  getNetworkIp: () => ipcRenderer.invoke('get-network-ip'),
  getNetworkIps: () => ipcRenderer.invoke('get-network-ips'),
  isPhoneTransferInstalled: () => ipcRenderer.invoke('phone-transfer:is-installed'),
  requestFirewallAccess: () => ipcRenderer.invoke('phone-transfer:request-firewall'),
  removePhoneTransferFirewall: () => ipcRenderer.invoke('phone-transfer:remove-firewall'),
  onAppClosing: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('app-closing', handler);
    return () => ipcRenderer.removeListener('app-closing', handler);
  },
  acknowledgeAppClose: () => ipcRenderer.send('app-close-session-complete'),
  checkPhoneTransferGateway: (sessionId) => ipcRenderer.invoke('phone-transfer:check-gateway', sessionId),
  onPhoneTransferInstalledChanged: (callback) => {
    const handler = (_event, installed) => callback(Boolean(installed));
    ipcRenderer.on('phone-transfer:installed-state-changed', handler);
    return () => ipcRenderer.removeListener('phone-transfer:installed-state-changed', handler);
  },

  saveToDownloads: (filename, base64Data) =>
    ipcRenderer.invoke('save-to-downloads', filename, base64Data),

  saveFileAs: (filename, base64Data, conversionMeta) =>
    ipcRenderer.invoke('save-file-dialog', filename, base64Data, conversionMeta),

  selectDirectory: (options) =>
    ipcRenderer.invoke('select-directory-dialog', options),

  openPath: (filePath) =>
    ipcRenderer.invoke('shell:openPath', filePath),

  openExternal: (url) =>
    ipcRenderer.invoke('shell:openExternal', url),

  showItemInFolder: (filePath) =>
    ipcRenderer.invoke('shell:showItemInFolder', filePath),

  // ── Vault file: read a local .tceo file into a JS File object ────────────────
  // Returns { ok, buffer, name, size } or { ok: false, error }
  readLocalFile: (filePath) =>
    ipcRenderer.invoke('read-local-file', filePath),

  readClipboardFile: () =>
    ipcRenderer.invoke('read-clipboard-file'),

  // ── Mobile QR file transfer ──────────────────────────────────────────────────
  generateQrCode: (text, options) =>
    ipcRenderer.invoke('generate-qr-code', text, options),

  getNetworkIp: () =>
    ipcRenderer.invoke('get-network-ip'),

  requestFirewallAccess: () =>
    ipcRenderer.invoke('request-firewall-access'),

  // ── Vault file: subscribe to vault-file-open events from main process ────────
  // callback: (filePath: string) => void
  // Returns an unsubscribe function.
  onVaultFileOpen: (callback) => {
    const handler = (_event, { filePath }) => callback(filePath);
    ipcRenderer.on('vault-file-open', handler);
    return () => ipcRenderer.removeListener('vault-file-open', handler);
  },

  // The main process waits for the renderer to end the active phone session
  // before completing an actual app close. Minimize never uses this path.
  onAppClosing: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('app-closing', handler);
    return () => ipcRenderer.removeListener('app-closing', handler);
  },

  acknowledgeAppClose: () => ipcRenderer.send('app-close-session-complete'),

  // ── Floating Quick-Launch Square ──────────────────────────────────────────────
  getPathForFile: (file) => {
    try {
      return webUtils?.getPathForFile ? webUtils.getPathForFile(file) : (file?.path || '');
    } catch (_) {
      return file?.path || '';
    }
  },

  openQuickLaunch: (filePaths) =>
    ipcRenderer.invoke('quick-launch:open', filePaths),

  closeQuickLaunch: () =>
    ipcRenderer.invoke('quick-launch:close'),

  onQuickLaunchSmoothClose: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('quick-launch:smooth-close', handler);
    return () => ipcRenderer.removeListener('quick-launch:smooth-close', handler);
  },

  ensureQuickLaunchBackend: () =>
    ipcRenderer.invoke('quick-launch:ensure-backend'),

  pickPdfForQuickLaunch: () =>
    ipcRenderer.invoke('quick-launch:pick-pdf'),

  pickMultiplePdfsForQuickLaunch: () =>
    ipcRenderer.invoke('quick-launch:pick-pdfs'),

  saveQuickLaunchOutput: (payload) =>
    ipcRenderer.invoke('quick-launch:save-output', payload),

  showQuickLaunchNotice: (payload) =>
    ipcRenderer.invoke('quick-launch:notify', payload),

  onQuickLaunchInit: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('quick-launch:init', handler);
    return () => ipcRenderer.removeListener('quick-launch:init', handler);
  },

  openToolInMain: (payload) =>
    ipcRenderer.invoke('quick-launch:open-tool', payload),

  onQuickLaunchOpenTool: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('quick-launch:open-tool', handler);
    return () => ipcRenderer.removeListener('quick-launch:open-tool', handler);
  },

  openModuleInMain: (payload) =>
    ipcRenderer.invoke('quick-launch:open-module', payload),

  onQuickLaunchOpenModule: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('quick-launch:open-module', handler);
    return () => ipcRenderer.removeListener('quick-launch:open-module', handler);
  },

  // ── Exit confirmation (close while work is in progress) ─────────────────────
  onExitConfirmRequest: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('exit-confirm:request', handler);
    return () => ipcRenderer.removeListener('exit-confirm:request', handler);
  },

  confirmQuitApp: () =>
    ipcRenderer.invoke('exit-confirm:decision', 'quit'),

  showMinimizedExitConfirm: (payload) =>
    ipcRenderer.invoke('exit-confirm:show-desktop', payload),

  onExitConfirmSave: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('exit-confirm:save', handler);
    return () => ipcRenderer.removeListener('exit-confirm:save', handler);
  },

  sendDesktopExitDecision: (decision) =>
    ipcRenderer.invoke('exit-confirm:desktop-decision', decision),

  onDesktopExitUpdate: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('exit-confirm:desktop-update', handler);
    return () => ipcRenderer.removeListener('exit-confirm:desktop-update', handler);
  },

  // ── Desktop Notification Banner ───────────────────────────────────────────────
  closeNotifyBanner: () =>
    ipcRenderer.invoke('notify-banner:close'),

  onNotifyBannerUpdate: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('notify-banner:update', handler);
    return () => ipcRenderer.removeListener('notify-banner:update', handler);
  },

  // ── App Auto-Updater ──────────────────────────────────────────────────────────
  getUpdaterState: () =>
    ipcRenderer.invoke('updater:get-state'),

  checkForUpdates: () =>
    ipcRenderer.invoke('updater:check'),

  downloadUpdate: () =>
    ipcRenderer.invoke('updater:download'),

  installUpdate: () =>
    ipcRenderer.invoke('updater:install'),

  onUpdaterEvent: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('updater:event', handler);
    return () => ipcRenderer.removeListener('updater:event', handler);
  },

  // ── Background Audio Recorder ────────────────────────────────────────────────
  setRecorderBgArmed:     (armed) => ipcRenderer.invoke('audio-recorder:set-bg-armed', armed),
  previewRecorderWidget:  () => ipcRenderer.invoke('audio-recorder:preview-widget'),
  enableRecorderWakeLock: () => ipcRenderer.invoke('audio-recorder:enable-wake-lock'),
  startBgRecorder:        () => ipcRenderer.invoke('audio-recorder:start-bg'),
  stopBgRecorder:         (opts) => ipcRenderer.invoke('audio-recorder:stop-bg', opts),
  restoreRecorderApp:     () => ipcRenderer.invoke('audio-recorder:restore-app'),
  syncRecorderState:      (payload) => ipcRenderer.send('audio-recorder:sync-state', payload),
  sendRecorderFloatAction:(action) => ipcRenderer.send('audio-recorder:float-action', action),
  onRecorderStateUpdate:  (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('audio-recorder:state-update', handler);
    return () => ipcRenderer.removeListener('audio-recorder:state-update', handler);
  },
  onRecorderFloatAction:  (cb) => {
    const handler = (_e, action) => cb(action);
    ipcRenderer.on('audio-recorder:float-action', handler);
    return () => ipcRenderer.removeListener('audio-recorder:float-action', handler);
  },
});


// ─── Module management API ────────────────────────────────────────────────────
contextBridge.exposeInMainWorld('electronAPI', {
  appVersion: process.env.npm_package_version || ipcRenderer.sendSync('get-app-version'),

  // Status read/write
  readModulesJson:  ()                    => ipcRenderer.invoke('read-modules-json'),
  writeModulesJson: (moduleId, status)    => ipcRenderer.invoke('write-modules-json', moduleId, status),
  getBuildInfo:     ()                    => ipcRenderer.invoke('get-build-info'),

  // Optional Phone Transfer feature lifecycle
  getPhoneTransferFeatureStatus: ()       => ipcRenderer.invoke('phone-transfer:get-status'),
  downloadPhoneTransferFeature:  ()       => ipcRenderer.invoke('phone-transfer:download'),
  cancelPhoneTransferDownload:   ()       => ipcRenderer.invoke('phone-transfer:cancel-download'),
  installPhoneTransferFeature:   ()       => ipcRenderer.invoke('phone-transfer:install'),
  uninstallPhoneTransferFeature: ()       => ipcRenderer.invoke('phone-transfer:uninstall'),
  onPhoneTransferDownloadProgress: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('phone-transfer:download-progress', handler);
    return () => ipcRenderer.removeListener('phone-transfer:download-progress', handler);
  },

  // Download lifecycle
  startModuleDownload:      ({ moduleId, downloadUrl }) => ipcRenderer.invoke('start-module-download', { moduleId, downloadUrl }),
  cancelModuleDownload:     ()                           => ipcRenderer.invoke('cancel-module-download'),
  resumeModuleDownload:     ()                           => ipcRenderer.invoke('resume-module-download'),
  getActiveModuleDownload:  ()                           => ipcRenderer.invoke('get-active-module-download'),

  // Install lifecycle (Step 2 of 2)
  startModuleInstall:       ({ moduleId })               => ipcRenderer.invoke('start-module-install', { moduleId }),
  cancelModuleInstall:      ()                           => ipcRenderer.invoke('cancel-module-install'),

  // Download events (renderer subscribes to these)
  onModuleDownloadProgress: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('module-download-progress', handler);
    return () => ipcRenderer.removeListener('module-download-progress', handler);
  },
  onModuleDownloadComplete: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('module-download-complete', handler);
    return () => ipcRenderer.removeListener('module-download-complete', handler);
  },
  onModuleDownloadError: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('module-download-error', handler);
    return () => ipcRenderer.removeListener('module-download-error', handler);
  },
  onModuleDownloadCancelled: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('module-download-cancelled', handler);
    return () => ipcRenderer.removeListener('module-download-cancelled', handler);
  },

  // Install events (renderer subscribes to these)
  onModuleInstallProgress: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('module-install-progress', handler);
    return () => ipcRenderer.removeListener('module-install-progress', handler);
  },
  onModuleInstallComplete: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('module-install-complete', handler);
    return () => ipcRenderer.removeListener('module-install-complete', handler);
  },
  onModuleInstallError: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('module-install-error', handler);
    return () => ipcRenderer.removeListener('module-install-error', handler);
  },
  onModuleInstallCancelled: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('module-install-cancelled', handler);
    return () => ipcRenderer.removeListener('module-install-cancelled', handler);
  },

  // ── Database & History API ───────────────────────────────────────────────────
  addConversion:       (data)     => ipcRenderer.invoke('db:add-conversion', data),
  getAllConversions:   ()         => ipcRenderer.invoke('db:get-all-conversions'),
  deleteConversion:    (id)       => ipcRenderer.invoke('db:delete-conversion', id),
  clearAll:            ()         => ipcRenderer.invoke('db:clear-all'),
  clearAllConversions: ()         => ipcRenderer.invoke('db:clear-all'),
  checkFileExists:     (filePath) => ipcRenderer.invoke('db:check-file-exists', filePath),

  // Conversion events
  onConversionRecorded: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('conversion-recorded', handler);
    return () => ipcRenderer.removeListener('conversion-recorded', handler);
  },
  onConversionCleared: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('conversion-history-cleared', handler);
    return () => ipcRenderer.removeListener('conversion-history-cleared', handler);
  },
  onConversionDeleted: (cb) => {
    const handler = (_e, id) => cb(id);
    ipcRenderer.on('conversion-deleted', handler);
    return () => ipcRenderer.removeListener('conversion-deleted', handler);
  },

  // ── OS / Shell helpers ───────────────────────────────────────────────────────
  showItemInFolder:    (filePath) => ipcRenderer.invoke('shell:showItemInFolder', filePath),
  openPath:            (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
  openExternal:        (url)      => ipcRenderer.invoke('shell:openExternal', url),
  getFileIcon:         (filePath) => ipcRenderer.invoke('shell:getFileIcon', filePath),
  selectDirectory:     (options) => ipcRenderer.invoke('select-directory-dialog', options),

  // ── Long Screen Shot status events ──────────────────────────────────────────
  onLongScreenshotStatus: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('long-screenshot:status', handler);
    return () => ipcRenderer.removeListener('long-screenshot:status', handler);
  },
});

contextBridge.exposeInMainWorld('toolceoConfig', {
  backendPort: 8765,
  backendUrl: 'http://127.0.0.1:8765',
});

// Double-clicking anywhere in the main app window smoothly closes Quick Launch if open.
if (typeof window !== 'undefined' && !window.location.pathname.endsWith('quick-launch.html')) {
  window.addEventListener('dblclick', () => {
    ipcRenderer.invoke('quick-launch:close-if-open');
  });
}
