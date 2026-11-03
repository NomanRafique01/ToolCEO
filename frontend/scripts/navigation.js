/**
 * navigation.js
 * Handles sidebar nav activation, page title, explore-section swapping,
 * and breadcrumb bar updates.
 *
 * When a category nav item is clicked (Documents, Audio, Images, etc.) the
 * "Explore Tools" grid inside the dashboard is replaced with that category's
 * format cards.  Clicking Dashboard restores the original grid.
 *
 * The sidebar, topbar, hero card, drop zone, breadcrumb bar, recent
 * panel, and features strip are all UNTOUCHED — only the explore-section
 * inner content changes.
 */

import { renderDocumentFormats, renderDocumentToolView, setNavigateToModule as setDocNav } from './documents.js';
import { renderEbookFormats,    renderEbookToolView,    setNavigateToModule as setEbookNav } from './ebooks.js';
import { renderAudioFormats,    setNavigateToModule as setAudioNav } from './audio.js';
import { renderVideoFormats,    setNavigateToModule as setVideoNav } from './video.js';
import { renderDataFormats,     setNavigateToModule as setDataNav } from './data.js';
import { renderImageFormats,    renderImageToolView,    setNavigateToModule as setImgNav } from './images.js';
import { renderModules, setPendingLockContext } from './modules.js';
import { renderFavourites, setNavigateToModule as setFavNav } from './favourites.js';
import { renderRecent } from './recent.js';
import { renderArchives, renderArchiveToolView, setNavigateToModule as setArchiveNav, setActivateNavForArchives, routeZipToExtractor } from './archives.js';
import { renderAllTools, setNavigateToModule as setAllToolsNav } from './allTools.js';
import { renderAbout }           from './about.js';
import { renderUpdatePage, refreshUpdatePage } from './updates.js';
import { setActiveTool }         from './toolstate.js';
import { loadModuleStatuses }    from './modulelock.js';
import { setZipExtractRouter }   from '../tools/shared/progress.js';
import { getToolById }           from './searchEngine.js';
import { pushNotification }      from './notificationStore.js';

// ── Category → renderer map ──────────────────────────────────────────────────
// Add future categories here.  Value is a function(container) that fills it.
const CATEGORY_RENDERERS = {
  Documents  : renderDocumentFormats,
  Audio      : renderAudioFormats,
  Video      : renderVideoFormats,
  Data       : renderDataFormats,
  Ebooks     : renderEbookFormats,
  Images     : renderImageFormats,
  Modules    : renderModules,
  Favorites  : renderFavourites,
  Favourites : renderFavourites,
  Recent     : renderRecent,
  Archives   : renderArchives,
  'All Tools': renderAllTools,
  AllTools   : renderAllTools,
  About      : renderAbout,
};

// The original "Explore Tools" grid HTML is captured once on first load so we
// can always restore it exactly when Dashboard is selected.
let originalExploreHTML = null;

// ── Breadcrumb ───────────────────────────────────────────────────────────────

/**
 * Renders the breadcrumb bar from an array of segment strings.
 * The last segment is styled as the active (bright) item.
 * @param {string[]} segments  e.g. ['Dashboard'] or ['Dashboard', 'Documents', 'PDF']
 */
export function setBreadcrumb(segments) {
  const bar = document.getElementById('breadcrumb-bar');
  if (!bar) return;

  bar.innerHTML = segments
    .map((seg, i) => {
      const isLast = i === segments.length - 1;
      const label = `<span class="bc-label${isLast ? ' bc-label--active' : ''}">${seg}</span>`;
      const sep   = i < segments.length - 1
        ? '<span class="bc-sep" aria-hidden="true">/</span>'
        : '';
      return `<span class="bc-segment">${label}${sep}</span>`;
    })
    .join('');
}

export function initNavigation() {
  const navItems    = document.querySelectorAll('.nav-item');
  const pageTitle   = document.getElementById('page-title');
  const exploreSection = document.getElementById('explore-section');
  const updateItem = document.getElementById('nav-item-update');
  let updaterStatus = null;

  function renderUpdaterStatus(nextStatus) {
    if (!nextStatus) return;
    updaterStatus = { ...updaterStatus, ...nextStatus };
    const { state, version, progress } = updaterStatus;
        if (updateItem) {
      updateItem.dataset.updateState = state || 'up-to-date';
      const badge = document.getElementById('nav-update-badge');
      if (badge) {
        badge.style.display = (state === 'available' || state === 'ready_to_install') ? 'inline-block' : 'none';
      }
      const ariaLabel = state === 'available'
        ? `ToolCEO update ${version || ''} is available.`
        : state === 'ready_to_install'
          ? 'ToolCEO update is ready to install.'
          : state === 'downloading'
            ? `Downloading ToolCEO update: ${Math.round(Number(progress && progress.percent) || 0)}%.`
            : 'Open application updates.';
      updateItem.setAttribute('aria-label', ariaLabel);
    }
    refreshUpdatePage(updaterStatus);
  }

  async function requestUpdateAction() {
    const state = updaterStatus && updaterStatus.state;
    if (state === 'available') {
      renderUpdaterStatus({ state: 'downloading', progress: { percent: 0 } });
      document.dispatchEvent(new CustomEvent('toolceo:app-update-request', {
        detail: { state, version: updaterStatus.version || null },
      }));
      return;
    }

    if (state === 'ready_to_install') {
      document.dispatchEvent(new CustomEvent('toolceo:app-update-request', {
        detail: { state, version: updaterStatus.version || null },
      }));
      return;
    }

    if (state === 'downloading') return;

    if (window.electronAPI?.updater?.checkForUpdates) {
      renderUpdaterStatus({ state: 'checking' });
      const nextStatus = await window.electronAPI.updater.checkForUpdates({ announce: true });
      renderUpdaterStatus(nextStatus);
    }
  }

  function announceAvailableUpdate(update) {
    const version = update && update.version ? `v${update.version}` : 'a new version';
    pushNotification({
      type: 'info',
      message: `New version available (${version})`,
      detail: 'Download the update when you are ready.',
      actionLabel: 'Download Update',
      onAction: requestUpdateAction,
      allowDuringRestore: true,
    });
  }

  // Capture the default grid HTML on boot
  if (exploreSection && originalExploreHTML === null) {
    originalExploreHTML = exploreSection.innerHTML;
  }

  // Seed breadcrumb on first load
  setBreadcrumb(['Dashboard']);

  // Load module statuses early so all renderers see them synchronously.
  // The promise is fire-and-forget; renderers called before it resolves will
  // treat everything as not_installed (the safe default).
  loadModuleStatuses();

  // ── Wire up the locked-card → Modules redirect for all category scripts ────
  function navigateToModule(moduleId, toolLabel) {
    setPendingLockContext({ moduleId, toolLabel });
    activateNav('Modules');
  }
  setDocNav(navigateToModule);
  setEbookNav(navigateToModule);
  setAudioNav(navigateToModule);
  setVideoNav(navigateToModule);
  setDataNav(navigateToModule);
  setImgNav(navigateToModule);
  setArchiveNav(navigateToModule);
  setFavNav(navigateToModule);
  setAllToolsNav(navigateToModule);

  function activateNav(label) {
    // ── Sidebar highlight ────────────────────────────────────────────────
    navItems.forEach((n) => n.classList.remove('active'));
    const target = [...navItems].find((n) => n.dataset.label === label || (label === 'Favourites' && n.dataset.label === 'Favorites') || (label === 'Favorites' && n.dataset.label === 'Favourites'));
    if (target) {
      target.classList.add('active');
      if (pageTitle) pageTitle.textContent = (label === 'Favorites' || label === 'Favourites') ? 'Favourites' : label;
    }

    // ── Breadcrumb update ────────────────────────────────────────────────
    if (label === 'Dashboard') {
      setBreadcrumb(['Dashboard']);
    } else if (label === 'Favorites' || label === 'Favourites') {
      setBreadcrumb(['Dashboard', 'Favourites']);
    } else {
      setBreadcrumb(['Dashboard', label]);
    }

    // ── Dashboard hero/recent columns visibility ─────────────────────────
    const dashPanel = document.getElementById('dashboard-panel');
    if (dashPanel) {
      if (label === 'Modules') {
        dashPanel.classList.add('modules-active');
      } else {
        dashPanel.classList.remove('modules-active');
      }

      if (label === 'Update') {
        dashPanel.classList.add('updates-active');
      } else {
        dashPanel.classList.remove('updates-active');
      }

      if (label === 'Recent') {
        dashPanel.classList.add('recent-active');
        setActiveTool(null);
      } else {
        dashPanel.classList.remove('recent-active');
      }

      if (label === 'Favorites' || label === 'Favourites') {
        setActiveTool(null);
      }

      if (label === 'About') {
        dashPanel.classList.add('about-active');
        document.body.classList.add('about-active');
      } else {
        dashPanel.classList.remove('about-active');
        document.body.classList.remove('about-active');
      }

      const searchArea = document.querySelector('.topbar-search-area');
      if (searchArea) {
        if (label === 'About') {
          searchArea.style.display = 'none';
        } else {
          searchArea.style.display = '';
        }
      }
      const searchInput = document.getElementById('header-search-input');
      if (searchInput) {
        searchInput.value = '';
        searchInput.blur();
      }
      const searchClear = document.getElementById('header-search-clear');
      if (searchClear) searchClear.style.display = 'none';
      const searchDropdown = document.getElementById('header-search-dropdown');
      if (searchDropdown) searchDropdown.style.display = 'none';
      const searchWrap = document.getElementById('header-search-wrap');
      if (searchWrap) searchWrap.classList.remove('is-focused');
    }

    // ── Explore-section swap ─────────────────────────────────────────────
    if (!exploreSection) return;

    if (label === 'Update') {
      renderUpdatePage(exploreSection, updaterStatus || { state: 'up-to-date' }, requestUpdateAction, () => activateNav('Dashboard'));
    } else if (CATEGORY_RENDERERS[label]) {
      // Inject category format grid
      CATEGORY_RENDERERS[label](exploreSection, activateNav);
    } else {
      // Restore default Explore Tools grid (Dashboard or unmapped items)
      // Clear any active tool so the hero card resets to its default state
      setActiveTool(null);
      exploreSection.innerHTML = originalExploreHTML;
      bindToolCardClicks(activateNav);
    }

    exploreSection.classList.remove('explore-swap-fade');
    void exploreSection.offsetWidth;
    exploreSection.classList.add('explore-swap-fade');

    // ── Scroll explore section into view so the user sees the tools ──────
    // #main-content is a fixed-position scroll container, so we must scroll it
    // directly rather than using scrollIntoView (which doesn't cross fixed roots).
    setTimeout(() => {
      const mainContent = document.getElementById('main-content');
      if (mainContent) {
        mainContent.scrollTo({ top: exploreSection.offsetTop - 16, behavior: 'smooth' });
      }
    }, 60);
  }

  // ── Wire activateNav into archives and progress for ZIP extract shortcut ────
  setActivateNavForArchives(activateNav);
  setZipExtractRouter((file) => routeZipToExtractor(file, activateNav));

  navItems.forEach((item) => {
    item.addEventListener('click', () => {
      if (item.dataset.label === 'Update') {
        activateNav('Update');
        return;
      }
      setActiveTool(null);
      activateNav(item.dataset.label);
    });
  });

  if (updateItem) {
    updateItem.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activateNav('Update');
      }
    });
  }

    window.addEventListener('online', () => {
    if (window.electronAPI?.updater?.checkForUpdates) {
      void window.electronAPI.updater.checkForUpdates().then((status) => {
        if (status) renderUpdaterStatus(status);
      }).catch(() => {});
    }
    document.dispatchEvent(new CustomEvent('toolceo:system-online'));
  });
  const updater = window.electronAPI && window.electronAPI.updater;
  if (updater) {
    updater.getStatus().then(renderUpdaterStatus).catch(() => {});
    updater.onUpdateAvailable((update) => {
      renderUpdaterStatus({ state: 'available', ...update });
      if (update.announce) announceAvailableUpdate(update);
    });
    updater.onUpdateNotAvailable((update) => {
      renderUpdaterStatus({ state: 'up-to-date', ...update });
    });
    updater.onDownloadProgress((progress) => {
      renderUpdaterStatus({ state: 'downloading', progress });
    });
    updater.onUpdateDownloaded((update) => {
      renderUpdaterStatus({ state: 'ready_to_install', ...update });
      pushNotification({
        type: 'success',
        message: 'Update ready to install',
        detail: 'Restart ToolCEO whenever you are ready to apply it.',
        actionLabel: 'Restart ToolCEO',
        onAction: requestUpdateAction,
        allowDuringRestore: true,
      });
    });
    updater.onError(({ message, announce }) => {
      renderUpdaterStatus({ state: 'error' });
      if (!announce) return;
      pushNotification({ type: 'error', message: 'Update check failed', detail: message || 'Please try again later.', allowDuringRestore: true });
    });
    updater.onDownloadCancelled(() => {
      updater.getStatus().then(renderUpdaterStatus).catch(() => {});
    });
    updater.onConnectionStatus((payload) => {
      const { reason, announce } = payload || {};
      updater.getStatus().then(renderUpdaterStatus).catch(() => {});
      if (reason === 'connection-restored') {
        pushNotification({
          type: 'info',
          message: 'Connection restored',
          detail: 'Retrying the update download…',
          allowDuringRestore: true,
        });
        return;
      }
      if (!announce) return;
      const lost = reason === 'connection-lost';
      pushNotification({
        type: 'warning',
        message: lost ? 'Connection lost during update download' : 'No internet connection',
        detail: lost
          ? 'ToolCEO will retry the download automatically once you are back online.'
          : 'Connect to the internet to check for or download updates.',
        allowDuringRestore: true,
      });
    });
  }

  // Bind View All link on dashboard recent panel
  const viewAllBtn = document.querySelector('.recent-view-all');
  if (viewAllBtn) {
    viewAllBtn.style.cursor = 'pointer';
    viewAllBtn.addEventListener('click', () => activateNav('Recent'));
  }

  // Bind tool-card clicks on the default grid
  bindToolCardClicks(activateNav);

  /**
   * Resolves the parent category navigation label for a tool based on
   * its family, familyLabel, or well-known tool ID prefixes.
   * @param {object} tool
   * @returns {string} One of: 'Documents', 'Images', 'Ebooks', 'Archives', 'Audio', 'Video', 'Data'
   */
  function resolveToolNavLabel(tool) {
    if (!tool) return 'Documents';
    const fam = (tool.family || '').toLowerCase();
    if (fam === 'document') return 'Documents';
    if (fam === 'image') return 'Images';
    if (fam === 'ebook') return 'Ebooks';
    if (fam === 'archive') return 'Archives';
    if (fam === 'audio') return 'Audio';
    if (fam === 'video') return 'Video';
    if (fam === 'data') return 'Data';

    if (tool.familyLabel) {
      const fl = tool.familyLabel.toLowerCase();
      if (fl.includes('doc')) return 'Documents';
      if (fl.includes('img') || fl.includes('image')) return 'Images';
      if (fl.includes('ebook') || fl.includes('book')) return 'Ebooks';
      if (fl.includes('archive') || fl.includes('zip')) return 'Archives';
      if (fl.includes('audio')) return 'Audio';
      if (fl.includes('video')) return 'Video';
      if (fl.includes('data')) return 'Data';
    }

    const id = (tool.id || '').toLowerCase();
    if (
      ['merge', 'split', 'compress', 'encrypt', 'rotate', 'extractor', 'watermark', 'editor', 'images-pdf'].includes(id) ||
      id.startsWith('pdf-') || id.startsWith('docx-') || id.startsWith('xlsx-') ||
      id.startsWith('pptx-') || id.startsWith('txt-') || id.startsWith('odt-') || id.startsWith('csv-')
    ) {
      return 'Documents';
    }
    if (
      id === 'image_compressor' || id.startsWith('jpg-') || id.startsWith('png-') ||
      id.startsWith('webp-') || id.startsWith('svg-') || id.startsWith('gif-') ||
      id.startsWith('bmp-') || id.startsWith('tiff-') || id.startsWith('ico-')
    ) {
      return 'Images';
    }
    if (id.startsWith('epub-') || id.startsWith('mobi-') || id.startsWith('azw3-') || id.startsWith('fb2-')) {
      return 'Ebooks';
    }
    if (
      id.startsWith('archive-') || id.startsWith('zip-') || id.startsWith('rar-') ||
      id.startsWith('7z-') || id.startsWith('tar-') || id.startsWith('gz-')
    ) {
      return 'Archives';
    }
    if (id.startsWith('audio-') || ['mp3', 'wav', 'flac', 'aac', 'ogg', 'wma', 'm4a'].includes(id)) {
      return 'Audio';
    }
    if (id.startsWith('video-') || ['mp4', 'webm', 'mkv', 'avi', 'mov', 'flv'].includes(id)) {
      return 'Video';
    }
    return 'Documents';
  }

  /**
   * Navigates directly to a tool's dedicated category & format panel,
   * clearing any conflicting states (Modules, Recent, About, etc.),
   * activating the tool in the hero dropzone, and selecting its card.
   * @param {object} tool  The enriched tool spec from searchEngine / toolstate
   */
  function navigateToTool(tool) {
    if (!tool) return;

    // Enrich tool if we have its registered metadata (family, label, etc.)
    const enriched = (tool && tool.id) ? getToolById(tool.id) : null;
    const fullTool = enriched ? { ...enriched, ...tool } : tool;

    // 1. Resolve family and category navigation label
    const navLabel = resolveToolNavLabel(fullTool);

    // 2. Clear any conflicting panel states (modules-active, recent-active, about-active)
    const dashPanel = document.getElementById('dashboard-panel');
    if (dashPanel) {
      dashPanel.classList.remove('modules-active', 'recent-active', 'about-active');
    }
    document.body.classList.remove('about-active');

    const searchArea = document.querySelector('.topbar-search-area');
    if (searchArea) searchArea.style.display = '';

    const searchInput = document.getElementById('header-search-input');
    if (searchInput) {
      searchInput.value = '';
      searchInput.blur();
    }
    const searchClear = document.getElementById('header-search-clear');
    if (searchClear) searchClear.style.display = 'none';
    const searchDropdown = document.getElementById('header-search-dropdown');
    if (searchDropdown) searchDropdown.style.display = 'none';
    const searchWrap = document.getElementById('header-search-wrap');
    if (searchWrap) searchWrap.classList.remove('is-focused');

    // 3. Update sidebar nav items highlight to the target category
    navItems.forEach((n) => {
      n.classList.remove('active');
      if (n.dataset && n.dataset.label === navLabel) {
        n.classList.add('active');
      }
    });

    if (pageTitle) pageTitle.textContent = navLabel;

    // 4. Render the specific category tool view into exploreSection
    if (exploreSection) {
      if (navLabel === 'Documents') {
        renderDocumentToolView(exploreSection, activateNav, fullTool.id);
      } else if (navLabel === 'Images') {
        renderImageToolView(exploreSection, activateNav, fullTool.id);
      } else if (navLabel === 'Ebooks') {
        renderEbookToolView(exploreSection, activateNav, fullTool.id);
      } else if (navLabel === 'Archives') {
        renderArchiveToolView(exploreSection, activateNav, fullTool.id);
      } else if (CATEGORY_RENDERERS[navLabel]) {
        CATEGORY_RENDERERS[navLabel](exploreSection, activateNav);
      }

      exploreSection.classList.remove('explore-swap-fade');
      void exploreSection.offsetWidth;
      exploreSection.classList.add('explore-swap-fade');
    }

    // 5. Activate the tool in toolstate (this updates the hero dropzone)
    const isConvert = fullTool.tag === 'Convert' || (fullTool.label && (fullTool.label.includes('→') || fullTool.label.includes('to')));
    const mainText = fullTool.mainText || (isConvert
      ? `Drop file to Convert ${fullTool.label}`
      : `Select File to ${fullTool.label}`);
    const subText = fullTool.subText || (isConvert
      ? `or click to select a file for ${fullTool.label}`
      : `or click to pick your file`);

    setActiveTool({
      id         : fullTool.id,
      label      : fullTool.label,
      mainText   : mainText,
      subText    : subText,
      icon       : fullTool.icon       || null,
      color      : fullTool.color      || '#00E5C0',
      bg         : fullTool.bg         || 'rgba(0,229,192,0.12)',
      tag        : fullTool.tag        || fullTool.familyLabel || (isConvert ? 'Convert' : 'Tool'),
      family     : fullTool.family     || navLabel.toLowerCase(),
      familyLabel: fullTool.familyLabel || navLabel,
    });

    // 6. Highlight the card in the explore grid
    if (exploreSection) {
      const highlightCard = () => {
        const card = exploreSection.querySelector(`.fmt-card[data-id="${fullTool.id}"]`);
        if (card) {
          exploreSection.querySelectorAll('.fmt-card').forEach((c) => c.classList.remove('selected'));
          card.classList.add('selected');
        }
      };
      highlightCard();
      setTimeout(highlightCard, 60);
    }

    // 7. Scroll to top so hero dropzone with the selected tool is immediately visible
    const mainContent = document.getElementById('main-content');
    if (mainContent) {
      mainContent.scrollTop = 0;
      requestAnimationFrame(() => { mainContent.scrollTop = 0; });
    }
  }

  // ── Handle clicking the background progress bar / card or "View Tool" button ──
  // Navigates directly back to the tool's actual parent card page and selects its card.
  document.addEventListener('bg-job-switch', (e) => {
    const tool = e.detail && e.detail.tool;
    if (tool) {
      navigateToTool(tool);
    }
  });

  return { activateNav, navigateToTool };
}

// Called after restoring the original grid so tool-card clicks keep working
export function bindToolCardClicks(activateNav) {
  document.querySelectorAll('.tool-card').forEach((card) => {
    card.addEventListener('click', () => {
      const label = card.dataset.nav;
      if (label) {
        // Clear any previously selected tool when jumping to a new category
        setActiveTool(null);
        activateNav(label);
      }
    });
  });
}
