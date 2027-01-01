/**
 * main.js  (entry point)
 * Bootstraps all UI modules after the DOM is ready.
 * Navigation must load first — it imports the category renderers directly.
 */

import { initNavigation }           from './navigation.js';
import { initDropZone }             from './dropzone.js';
import { initQuickConvert }         from './quickconvert.js';
import { initNotificationBanner }   from './notificationBanner.js';
import { initExitConfirm }          from './exitConfirm.js';
import { initVaultFileHandler }     from './vaultFileHandler.js';
import { initModuleDownloadPanel }  from './moduleDownload.js';
import { initFavourites }           from './favourites.js';
import { initHistoryTracker }       from './historyTracker.js';
import { initRecentWidget }         from './recentWidget.js';
import { initHeaderSearch }         from './headerSearch.js';
import { initSearchEngine, getToolCounts } from './searchEngine.js';
import { initUpdates }              from './updates.js';
import { handleSliceCutterFilePicked } from '../tools/custom/slice_cutter/slice_cutter.js';

const _HARDWARE_MEDIA_KEYS = new Set([
  'AudioVolumeUp',
  'AudioVolumeDown',
  'AudioVolumeMute',
  'MediaPlayPause',
  'MediaStop',
  'MediaTrackNext',
  'MediaTrackPrevious',
]);
let _mediaKeyTimer = null;

function _suppressMediaKeyFocus(e) {
  if (!_HARDWARE_MEDIA_KEYS.has(e.key)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  document.documentElement.classList.add('tceo-media-key');
  if (_mediaKeyTimer) clearTimeout(_mediaKeyTimer);
  _mediaKeyTimer = setTimeout(() => {
    document.documentElement.classList.remove('tceo-media-key');
    _mediaKeyTimer = null;
  }, 600);
  const active = document.activeElement;
  if (active && active !== document.body && typeof active.blur === 'function') {
    const tag = active.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !active.isContentEditable) {
      active.blur();
    }
  }
}

function _syncDashboardToolCounts() {
  const counts = getToolCounts();
  const categoryCounts = {
    Documents: counts.document,
    Images: counts.image,
    Audio: counts.audio,
    Ebooks: counts.ebook,
    Archives: counts.archive,
    'Custom Tools': counts.custom,
    'All Tools': counts.total,
  };

  for (const [category, count] of Object.entries(categoryCounts)) {
    const card = document.querySelector(`.tool-card[data-nav="${category}"]`);
    const countEl = card?.querySelector('.tool-count');
    if (countEl) countEl.textContent = `${count} tools`;
  }
}

window.addEventListener('keydown', _suppressMediaKeyFocus, true);
window.addEventListener('keyup', _suppressMediaKeyFocus, true);

document.addEventListener('DOMContentLoaded', () => {
  const { activateNav, navigateToTool, navigateToModule } = initNavigation();
  // Pre-warm the offline Fuse.js search index immediately so it is ready
  // before the user types anything. This is fast (<5 ms) and non-blocking.
  try {
    initSearchEngine();
    _syncDashboardToolCounts();
  } catch (_) {}
  initHeaderSearch({ activateNav, navigateToTool });
  initDropZone();
  initQuickConvert();
  initNotificationBanner();
  initUpdates();
  initExitConfirm();
  initModuleDownloadPanel();
  initFavourites({ activateNav });
  initHistoryTracker();
  initRecentWidget();

  // Register Electron IPC listener for .tceo double-click / CLI open events.
  // navContext is passed so the handler can drive the sidebar navigation.
  initVaultFileHandler({ activateNav });

  window.toolceo?.onQuickLaunchOpenModule?.(({ moduleId, toolLabel }) => {
    if (!moduleId) return;
    navigateToModule(moduleId, toolLabel || '');
  });

  window.toolceo?.onQuickLaunchOpenTool?.(async ({ toolId, filePath }) => {
    if (!toolId) return;
    navigateToTool({ id: toolId });
    if (toolId === 'slice-cutter' && filePath && window.toolceo?.readLocalFile) {
      const readRes = await window.toolceo.readLocalFile(filePath);
      if (readRes?.ok) {
        const name = filePath.split(/[\\/]/).pop();
        const lower = name.toLowerCase();
        const mime = lower.endsWith('.png')
          ? 'image/png'
          : (lower.endsWith('.jpg') || lower.endsWith('.jpeg'))
            ? 'image/jpeg'
            : lower.endsWith('.svg')
              ? 'image/svg+xml'
              : lower.endsWith('.webp')
                ? 'image/webp'
                : 'application/octet-stream';
        const file = new File([readRes.buffer], name, { type: mime });
        setTimeout(() => handleSliceCutterFilePicked(file), 60);
      }
    }
  });
});
