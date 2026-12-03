/**
 * main.js  (entry point)
 * Bootstraps all UI modules after the DOM is ready.
 * Navigation must load first — it imports the category renderers directly.
 */

import { initNavigation }           from './navigation.js';
import { initDropZone }             from './dropzone.js';
import { initQuickConvert }         from './quickconvert.js';
import { initNotificationBanner }   from './notificationBanner.js';
import { initVaultFileHandler }     from './vaultFileHandler.js';
import { initModuleDownloadPanel }  from './moduleDownload.js';
import { initFavourites }           from './favourites.js';
import { initHistoryTracker }       from './historyTracker.js';
import { initRecentWidget }         from './recentWidget.js';
import { initHeaderSearch }         from './headerSearch.js';
import { initSearchEngine }         from './searchEngine.js';

document.addEventListener('DOMContentLoaded', () => {
  const { activateNav, navigateToTool } = initNavigation();
  // Pre-warm the offline Fuse.js search index immediately so it is ready
  // before the user types anything. This is fast (<5 ms) and non-blocking.
  try { initSearchEngine(); } catch (_) {}
  initHeaderSearch({ activateNav, navigateToTool });
  initDropZone();
  initQuickConvert();
  initNotificationBanner();
  initModuleDownloadPanel();
  initFavourites({ activateNav });
  initHistoryTracker();
  initRecentWidget();

  // Register Electron IPC listener for .tceo double-click / CLI open events.
  // navContext is passed so the handler can drive the sidebar navigation.
  initVaultFileHandler({ activateNav });

  // Temporary test button for the Floating Quick-Launch Square
  const tempQuickLaunchBtn = document.getElementById('temp-quick-launch-btn');
  if (tempQuickLaunchBtn) {
    tempQuickLaunchBtn.addEventListener('click', () => {
      window.toolceo?.openQuickLaunch?.(null);
    });
  }
});
