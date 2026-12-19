/**
 * modules.js
 * Renders the Modules page — shows installable engine modules with
 * two-step Download → Install workflow, status badges, action buttons,
 * and a detail modal.
 */

import { pushNotification } from './notificationStore.js';
import {
  startModuleDownload,
  startModuleInstall,
  cancelActiveOperation,
  isDownloadActive,
  getActivePhase,
  getActiveDownloadModuleId,
  syncActiveDownload
} from './moduleDownload.js';
import { smoothScrollTo } from './smoothScroll.js';

/** Thin local wrapper — avoids circular import with navigation.js */
function setBreadcrumb(segments) {
  const bar = document.getElementById('breadcrumb-bar');
  if (!bar) return;
  bar.innerHTML = segments
    .map((seg, i) => {
      const isLast = i === segments.length - 1;
      const label  = `<span class="bc-label${isLast ? ' bc-label--active' : ''}">${seg}</span>`;
      const sep    = i < segments.length - 1
        ? '<span class="bc-sep" aria-hidden="true">/</span>'
        : '';
      return `<span class="bc-segment">${label}${sep}</span>`;
    })
    .join('');
}

// ─── MODULE DEFINITIONS ───────────────────────────────────────────────────────

const MODULES = [
  {
    id: 'office',
    name: 'Office Module',
    engine: 'LibreOffice',
    size: '~302 MB',
    color: '#60A5FA',
    bg: 'rgba(96,165,250,0.15)',
    downloadUrl: 'https://github.com/NomanRafique01/ToolCEO_Modules/releases/download/v1.0.0/office-module.zip',
    icon: `<svg width="28" height="28" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="1" width="10" height="13" rx="1.5" stroke="currentColor" stroke-width="1.3"/>
      <path d="M8 1l4 4H8V1Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
      <line x1="4" y1="7"  x2="10" y2="7"  stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
      <line x1="4" y1="9"  x2="10" y2="9"  stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
      <line x1="4" y1="11" x2="7"  y2="11" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
    unlocks: [
      'Word, PowerPoint & Excel exports',
      'DOCX, PPTX & XLSX to PDF, HTML & ODF',
      'PDF to editable Word & HTML',
      'OpenDocument (ODT / ODP / ODS) support',
    ],
    desc: 'Full office suite conversion for Word, PowerPoint, Excel, and OpenDocument files.',
  },
  {
    id: 'ocr',
    name: 'Scan & OCR Module',
    engine: 'Tesseract',
    size: '~43 MB',
    color: '#F472B6',
    bg: 'rgba(244,114,182,0.15)',
    downloadUrl: 'https://github.com/NomanRafique01/ToolCEO_Modules/releases/download/v1.0.0/ocr-module.zip',
    icon: `<svg width="28" height="28" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="3" width="14" height="10" rx="1.5" stroke="currentColor" stroke-width="1.3"/>
      <line x1="4" y1="7"  x2="9"  y2="7"  stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
      <line x1="4" y1="9"  x2="7"  y2="9"  stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
      <circle cx="12" cy="8" r="1.5" stroke="currentColor" stroke-width="1.1"/>
    </svg>`,
    unlocks: [
      'Extract text from scanned PDFs',
      'Scanned PDFs to Word, Excel & HTML',
      'Image-to-text recognition (JPG, PNG, WEBP)',
      'Searchable plain-text & structured exports',
    ],
    desc: 'Optical character recognition for turning scanned PDFs and images into editable text.',
  },
  {
    id: 'document',
    name: 'Document Module',
    engine: 'Pandoc',
    size: '~40 MB',
    color: '#34D399',
    bg: 'rgba(52,211,153,0.15)',
    downloadUrl: 'https://github.com/NomanRafique01/ToolCEO_Modules/releases/download/v1.0.0/document-module.zip',
    icon: `<svg width="28" height="28" viewBox="0 0 16 16" fill="none">
      <path d="M4 2h5.5L13 5.5V13.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M9.5 2v3.5H13" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M6.2 8.2 4.8 9.6l1.4 1.4M9.8 8.2l1.4 1.4-1.4 1.4M8.4 7.8l-.8 3.6" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    unlocks: [
      'DOCX & ODT to Markdown & EPUB',
      'Plain text to EPUB, Markdown & RTF',
      'Clean markup & publishing workflows',
      'Cross-format text & document publishing',
    ],
    desc: 'Lightweight document and markup conversions powered by Pandoc.',
  },
  {
    id: 'ebook',
    name: 'eBook Module',
    engine: 'Calibre',
    size: '~267 MB',
    color: '#FBBF24',
    bg: 'rgba(251,191,36,0.15)',
    downloadUrl: 'https://github.com/NomanRafique01/ToolCEO_Modules/releases/download/v1.0.0/ebook-module.zip',
    icon: `<svg width="28" height="28" viewBox="0 0 16 16" fill="none">
      <path d="M8 13s-4-2-7-2V3c3 0 7 2 7 2s4-2 7-2v8c-3 0-7 2-7 2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
      <line x1="8" y1="5" x2="8" y2="13" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
    unlocks: [
      'Kindle & reader formats (MOBI, AZW3, FB2)',
      'EPUB to PDF, RTF & eReader formats',
      'Convert Kindle & FB2 books to EPUB',
      'Full library format compatibility',
    ],
    desc: 'Complete eBook library conversion across EPUB, Kindle, PDF, and reader formats.',
  },
  {
    id: 'media',
    name: 'Media Module',
    engine: 'FFmpeg + 7-Zip',
    size: '~40 MB',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    downloadUrl: 'https://github.com/NomanRafique01/ToolCEO_Modules/releases/download/v1.0.0/media-module.zip',
    icon: `<svg width="28" height="28" viewBox="0 0 16 16" fill="none">
      <rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" stroke-width="1.3"/>
      <path d="M6.5 5.75v4.5l4-2.25-4-2.25Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/>
      <path d="M1.5 5.5h1.5M1.5 10.5h1.5M13 5.5h1.5M13 10.5h1.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
    unlocks: [
      'Video transcoding (MP4, MKV, AVI, MOV, WEBM)',
      'Audio conversion (MP3, WAV, FLAC, AAC, OGG)',
      '7Z, RAR, TAR, GZ, XZ, CAB & DMG archives',
      'Archive encrypt, unlock, split & merge',
    ],
    desc: 'Audio/video transcoding with FFmpeg and full 7-Zip archive management.',
  },
  {
    id: 'downloader',
    name: 'Downloader Module',
    engine: 'yt-dlp + aria2',
    size: '~25 MB',
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.15)',
    downloadUrl: 'https://github.com/NomanRafique01/ToolCEO_Modules/releases/download/v1.0.0/downloader-module.zip',
    icon: `<svg width="28" height="28" viewBox="0 0 16 16" fill="none">
      <path d="M8 2v8M5 7.5 8 10.5l3-3" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M2.5 11.5v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
    </svg>`,
    unlocks: [
      'YouTube, Instagram, TikTok & 1,000+ sites',
      'Multi-connection fast video & audio fetching',
      'Selectable video quality (4K, 1080p, 720p, Best)',
      'Audio extraction (MP3, M4A, FLAC, WAV, OPUS)',
    ],
    desc: 'High-speed multi-connection media downloader powered by yt-dlp and aria2c.',
  },
];

// In-memory status map { office: 'installed'|'downloaded'|'not_downloaded', ... }
let _currentStatuses = {};

// ─── MODULE STATUS ────────────────────────────────────────────────────────────

/**
 * Load module statuses from modules.json / filesystem via IPC.
 */
async function _loadStatuses() {
  try {
    if (window.electronAPI && window.electronAPI.readModulesJson) {
      _currentStatuses = await window.electronAPI.readModulesJson();
      return _currentStatuses;
    }
    const res  = await fetch('../modules.json');
    const data = await res.json();
    _currentStatuses = Object.fromEntries(
      Object.entries(data.modules || {}).map(([k, v]) => [k, v.status])
    );
    return _currentStatuses;
  } catch (_) {
    _currentStatuses = {};
    return {};
  }
}

// ─── MODAL ────────────────────────────────────────────────────────────────────

function _openModal(mod, status) {
  const existing = document.getElementById('modules-modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'modules-modal-overlay';
  overlay.className = 'mod-modal-overlay';
  overlay.dataset.moduleId = mod.id;

  const isInstalling = (isDownloadActive() && getActiveDownloadModuleId() === mod.id && getActivePhase() === 'installing') || status === 'installing';
  const isDownloading = (isDownloadActive() && getActiveDownloadModuleId() === mod.id && getActivePhase() === 'downloading') || status === 'downloading';
  const isInstalled = status === 'installed';
  const isDownloaded = status === 'downloaded';

  let footerButtonsHTML = '';
  if (isInstalled) {
    footerButtonsHTML = `
      <button class="mod-modal-btn mod-modal-btn--installed" disabled>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
          <path d="M3 8l4 4 6-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Installed
      </button>
      <button class="mod-modal-btn mod-modal-btn--secondary" id="mod-modal-close-btn">Close</button>`;
  } else if (isInstalling) {
    footerButtonsHTML = `
      <button class="mod-modal-btn mod-modal-btn--busy" disabled>
        <svg class="mod-spinner" width="14" height="14" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/>
        </svg>
        Installing…
      </button>
      <button class="mod-modal-btn mod-modal-btn--cancel" id="mod-modal-cancel-op">Cancel</button>`;
  } else if (isDownloading) {
    footerButtonsHTML = `
      <button class="mod-modal-btn mod-modal-btn--busy" disabled>
        <svg class="mod-spinner" width="14" height="14" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/>
        </svg>
        Downloading…
      </button>
      <button class="mod-modal-btn mod-modal-btn--cancel" id="mod-modal-cancel-op">Cancel</button>`;
  } else if (isDownloaded) {
    footerButtonsHTML = `
      <button class="mod-modal-btn mod-modal-btn--install-now" id="mod-modal-install-btn">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Install Now
      </button>
      <button class="mod-modal-btn mod-modal-btn--secondary" id="mod-modal-later-btn">Install Later</button>`;
  } else {
    footerButtonsHTML = `
      <button class="mod-modal-btn mod-modal-btn--download" id="mod-modal-download-btn" style="--mod-color:${mod.color};--mod-bg:${mod.bg}">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
          <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 20h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
        Download Module
      </button>
      <button class="mod-modal-btn mod-modal-btn--secondary" id="mod-modal-close-btn">Cancel</button>`;
  }

  overlay.innerHTML = `
    <div class="mod-modal" role="dialog" aria-modal="true" aria-label="${mod.name} details" style="--mod-color:${mod.color};--mod-bg:${mod.bg}">
      <div class="mod-modal-header">
        <div class="mod-modal-icon-wrap">
          <div class="mod-modal-icon" style="background:${mod.bg};color:${mod.color}">${mod.icon}</div>
        </div>
        <div class="mod-modal-title-area">
          <h2 class="mod-modal-title">${mod.name}</h2>
          <span class="mod-modal-engine">Engine: ${mod.engine} &nbsp;·&nbsp; ${mod.size}</span>
        </div>
        <button class="mod-modal-close" aria-label="Close">&#x2715;</button>
      </div>

      <div class="mod-modal-body">
        <p class="mod-modal-intro">
          By downloading and installing this module you unlock these conversion tools:
        </p>
        <ul class="mod-modal-tool-list">
          ${mod.unlocks.map((u) => `
            <li class="mod-modal-tool-item">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" class="mod-modal-check" style="color:${mod.color}">
                <path d="M3 8l4 4 6-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              ${u}
            </li>`).join('')}
        </ul>
      </div>

      <div class="mod-modal-footer" id="mod-modal-footer">
        ${footerButtonsHTML}
      </div>
    </div>`;

  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.querySelector('.mod-modal-close').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  const closeBtn = overlay.querySelector('#mod-modal-close-btn');
  if (closeBtn) closeBtn.addEventListener('click', close);

  const laterBtn = overlay.querySelector('#mod-modal-later-btn');
  if (laterBtn) laterBtn.addEventListener('click', close);

  const downloadBtn = overlay.querySelector('#mod-modal-download-btn');
  if (downloadBtn) {
    downloadBtn.addEventListener('click', () => {
      startModuleDownload(mod);
      close();
    });
  }

  const installBtn = overlay.querySelector('#mod-modal-install-btn');
  if (installBtn) {
    installBtn.addEventListener('click', () => {
      startModuleInstall(mod);
      close();
    });
  }

  const cancelOpBtn = overlay.querySelector('#mod-modal-cancel-op');
  if (cancelOpBtn) {
    cancelOpBtn.addEventListener('click', () => {
      cancelActiveOperation(mod.id);
      close();
    });
  }
}

// ─── MAIN RENDERER ───────────────────────────────────────────────────────────

let _pendingLockContext = null;

export function setPendingLockContext(ctx) {
  _pendingLockContext = ctx;
}

export async function renderModules(container, activateNav) {
  window.__modulesActivateNav = activateNav;
  setBreadcrumb(['Dashboard', 'Modules']);

  container.innerHTML = `
    <div class="explore-header">
      <button class="fmt-back-btn" title="Back to Dashboard">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.6"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="fmt-category-icon" style="background:rgba(0,229,192,0.15);color:#00E5C0">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      </div>
      <span class="explore-title">Modules — Manage Engines</span>
    </div>
    <div class="mod-loading">Loading…</div>`;

  container.querySelector('.fmt-back-btn').addEventListener('click', () => {
    activateNav('Dashboard');
  });

  const statuses = await _loadStatuses();

  // Sync active operation from Electron if running
  if (window.electronAPI && window.electronAPI.getActiveModuleDownload) {
    try {
      const activeDl = await window.electronAPI.getActiveModuleDownload();
      if (activeDl && activeDl.moduleId) {
        syncActiveDownload(activeDl);
      }
    } catch (_) {}
  }

  // Build module cards
  const cardsHTML = MODULES.map((mod) => {
    const rawStatus = statuses[mod.id] || 'not_downloaded';
    const isInstalling = isDownloadActive() && getActiveDownloadModuleId() === mod.id && getActivePhase() === 'installing';
    const isDownloading = isDownloadActive() && getActiveDownloadModuleId() === mod.id && getActivePhase() === 'downloading';
    const isInstalled = rawStatus === 'installed';
    const isDownloaded = rawStatus === 'downloaded';

    let btnHTML    = '';

    if (isInstalled) {
      btnHTML = `
        <button class="mod-card-btn mod-card-btn--installed" disabled data-module-id="${mod.id}">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
            <path d="M3 8l4 4 6-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          Installed
        </button>`;
    } else if (isInstalling) {
      btnHTML = `
        <button class="mod-card-btn mod-card-btn--installing" disabled data-module-id="${mod.id}">
          <svg class="mod-spinner" width="12" height="12" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/>
          </svg>
          Installing…
        </button>`;
    } else if (isDownloading) {
      btnHTML = `
        <button class="mod-card-btn mod-card-btn--downloading" disabled data-module-id="${mod.id}">
          <svg class="mod-spinner" width="12" height="12" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/>
          </svg>
          Downloading…
        </button>`;
    } else if (isDownloaded) {
      btnHTML = `
        <button class="mod-card-btn mod-card-btn--install-now" data-action="install" data-module-id="${mod.id}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          Install Now
        </button>`;
    } else {
      btnHTML = `
        <button class="mod-card-btn mod-card-btn--download" data-action="download" data-module-id="${mod.id}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
            <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M5 20h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
          Download Module
        </button>`;
    }

    return `
      <div class="mod-card" data-module-id="${mod.id}"
           style="--mod-color:${mod.color};--mod-bg:${mod.bg}">
        <div class="mod-card-header">
          <div class="mod-card-icon">${mod.icon}</div>
        </div>
        <div class="mod-card-name">${mod.name}</div>
        <div class="mod-card-size">${mod.size}</div>
        <ul class="mod-card-unlocks">
          ${mod.unlocks.slice(0, 3).map((u) => `<li>${u}</li>`).join('')}
          ${mod.unlocks.length > 3 ? `<li class="mod-card-unlocks-more">+${mod.unlocks.length - 3} more…</li>` : ''}
        </ul>
        <div class="mod-card-actions">
          ${btnHTML}
        </div>
      </div>`;
  }).join('');

  container.innerHTML = `
    <div class="explore-header">
      <button class="fmt-back-btn" title="Back to Dashboard">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.6"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="fmt-category-icon" style="background:rgba(0,229,192,0.15);color:#00E5C0">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      </div>
      <span class="explore-title">Modules — Manage Engines</span>
    </div>

    <div class="pdf-zone-label">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="pdf-zone-icon">
        <circle cx="12" cy="12" r="3"/>
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
      </svg>
      Installable Modules
    </div>

    <div class="mod-grid">
      ${cardsHTML}
    </div>`;

  // Back → Dashboard
  container.querySelector('.fmt-back-btn').addEventListener('click', () => {
    activateNav('Dashboard');
  });

  // Event delegation on mod-grid for card and button clicks
  const modGrid = container.querySelector('.mod-grid');
  if (modGrid) {
    modGrid.addEventListener('click', (e) => {
      // 1. Check if action button was clicked
      const actionBtn = e.target.closest('.mod-card-btn');
      if (actionBtn) {
        e.stopPropagation();
        const modId = actionBtn.dataset.moduleId;
        const mod = MODULES.find((m) => m.id === modId);
        const action = actionBtn.dataset.action;

        if (!mod) return;

        if (action === 'download') {
          startModuleDownload(mod);
        } else if (action === 'install') {
          startModuleInstall(mod);
        } else if (action === 'cancel') {
          cancelActiveOperation(mod.id);
        }
        return;
      }

      // 2. Check if card was clicked (open modal)
      const card = e.target.closest('.mod-card');
      if (card) {
        const modId = card.dataset.moduleId;
        const mod = MODULES.find((m) => m.id === modId);
        const currentSt = _currentStatuses[modId] || 'not_downloaded';
        if (mod) _openModal(mod, currentSt);
      }
    });
  }

  // Locked-tool highlight context
  const ctx = _pendingLockContext;
  _pendingLockContext = null;

  if (ctx && ctx.moduleId) {
    const targetCard = container.querySelector(`.mod-card[data-module-id="${ctx.moduleId}"]`);
    const mod = MODULES.find((m) => m.id === ctx.moduleId);
    const toolLabel = ctx.toolLabel || 'This tool';
    const modName = mod ? mod.name : 'this module';
    const toolCount = mod ? (mod.unlocks.length - 1) : 0;

    pushNotification({
      type: 'warning',
      message: `Please download ${modName} in order to use ${toolLabel}.`,
      detail: `Download and install the ${modName} below to access this and ${toolCount} other conversion tools.`,
      autoDismiss: true,
    });

    if (targetCard) {
      container.querySelectorAll('.mod-card--highlighted').forEach((c) => {
        c.classList.remove('mod-card--highlighted');
      });
      targetCard.classList.add('mod-card--highlighted');
      requestAnimationFrame(() => {
        const mainContent = document.getElementById('main-content');
        if (mainContent && targetCard) {
          const cardTop = targetCard.getBoundingClientRect().top
            + mainContent.scrollTop
            - (mainContent.getBoundingClientRect().top || 0)
            - 80;
          smoothScrollTo(mainContent, Math.max(0, cardTop), 220);
        } else if (targetCard) {
          targetCard.scrollIntoView({ behavior: 'auto', block: 'center' });
        }
      });
    }
  }
}

/**
 * Directly update a module card and any open modal in the DOM without re-rendering the whole page.
 * @param {string} moduleId
 * @param {'not_downloaded' | 'downloading' | 'downloaded' | 'installing' | 'installed'} state
 * @param {number|null} percent
 */
export function updateModuleCardDOM(moduleId, state, percent = null) {
  _currentStatuses[moduleId] = state;
  const card = document.querySelector(`.mod-card[data-module-id="${moduleId}"]`);

  if (card) {
    const actions = card.querySelector('.mod-card-actions');
    const cleanPct = percent !== null ? Math.max(0, Math.min(100, Math.round(percent))) : 0;

    if (state === 'downloading') {
      if (actions && !actions.querySelector('.mod-card-btn--downloading')) {
        actions.innerHTML = `
          <button class="mod-card-btn mod-card-btn--downloading" disabled data-module-id="${moduleId}">
            <svg class="mod-spinner" width="12" height="12" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/>
            </svg>
            Downloading…
          </button>`;
      }
    } else if (state === 'downloaded') {
      if (actions) {
        actions.innerHTML = `
          <button class="mod-card-btn mod-card-btn--install-now" data-action="install" data-module-id="${moduleId}">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Install Now
          </button>`;
      }
    } else if (state === 'installing') {
      if (actions && !actions.querySelector('.mod-card-btn--installing')) {
        actions.innerHTML = `
          <button class="mod-card-btn mod-card-btn--installing" disabled data-module-id="${moduleId}">
            <svg class="mod-spinner" width="12" height="12" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/>
            </svg>
            Installing…
          </button>`;
      }
    } else if (state === 'installed') {
      if (actions) {
        actions.innerHTML = `
          <button class="mod-card-btn mod-card-btn--installed" disabled data-module-id="${moduleId}">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path d="M3 8l4 4 6-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Installed
          </button>`;
      }
    } else {
      // not_downloaded
      if (actions) {
        actions.innerHTML = `
          <button class="mod-card-btn mod-card-btn--download" data-action="download" data-module-id="${moduleId}">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
              <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M5 20h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
            Download Module
          </button>`;
      }
    }
  }

  // Update open modal if for this module
  const overlay = document.getElementById('modules-modal-overlay');
  if (overlay && overlay.dataset.moduleId === moduleId) {
    const footer = overlay.querySelector('#mod-modal-footer');
    if (footer) {
      const cleanPct = percent !== null ? Math.max(0, Math.min(100, Math.round(percent))) : 0;
      if (state === 'downloading') {
        if (!footer.querySelector('.mod-modal-btn--busy[data-busy-state="downloading"]')) {
          footer.innerHTML = `
            <button class="mod-modal-btn mod-modal-btn--busy" data-busy-state="downloading" disabled>
              <svg class="mod-spinner" width="14" height="14" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/>
              </svg>
              Downloading…
            </button>
            <button class="mod-modal-btn mod-modal-btn--cancel" id="mod-modal-cancel-op">Cancel</button>`;
          const cancelBtn = footer.querySelector('#mod-modal-cancel-op');
          if (cancelBtn) cancelBtn.addEventListener('click', () => { cancelActiveOperation(moduleId); overlay.remove(); });
        }
      } else if (state === 'downloaded') {
        footer.innerHTML = `
          <button class="mod-modal-btn mod-modal-btn--install-now" id="mod-modal-install-btn">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Install Now
          </button>
          <button class="mod-modal-btn mod-modal-btn--secondary" id="mod-modal-later-btn">Install Later</button>`;
        const installBtn = footer.querySelector('#mod-modal-install-btn');
        if (installBtn) {
          const mod = MODULES.find((m) => m.id === moduleId);
          installBtn.addEventListener('click', () => { if (mod) startModuleInstall(mod); overlay.remove(); });
        }
        const laterBtn = footer.querySelector('#mod-modal-later-btn');
        if (laterBtn) laterBtn.addEventListener('click', () => overlay.remove());
      } else if (state === 'installing') {
        if (!footer.querySelector('.mod-modal-btn--busy[data-busy-state="installing"]')) {
          footer.innerHTML = `
            <button class="mod-modal-btn mod-modal-btn--busy" data-busy-state="installing" disabled>
              <svg class="mod-spinner" width="14" height="14" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" stroke-dasharray="28" stroke-dashoffset="10"/>
              </svg>
              Installing…
            </button>
            <button class="mod-modal-btn mod-modal-btn--cancel" id="mod-modal-cancel-op">Cancel</button>`;
          const cancelBtn = footer.querySelector('#mod-modal-cancel-op');
          if (cancelBtn) cancelBtn.addEventListener('click', () => { cancelActiveOperation(moduleId); overlay.remove(); });
        }
      } else if (state === 'installed') {
        footer.innerHTML = `
          <button class="mod-modal-btn mod-modal-btn--installed" disabled>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path d="M3 8l4 4 6-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Installed
          </button>
          <button class="mod-modal-btn mod-modal-btn--secondary" id="mod-modal-close-btn">Close</button>`;
        const closeBtn = footer.querySelector('#mod-modal-close-btn');
        if (closeBtn) closeBtn.addEventListener('click', () => overlay.remove());
      } else {
        // not_downloaded
        const mod = MODULES.find((m) => m.id === moduleId);
        footer.innerHTML = `
          <button class="mod-modal-btn mod-modal-btn--download" id="mod-modal-download-btn" style="--mod-color:${mod?.color || '#00E5C0'};--mod-bg:${mod?.bg || 'rgba(0,229,192,0.15)'}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M5 20h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
            Download Module
          </button>
          <button class="mod-modal-btn mod-modal-btn--secondary" id="mod-modal-close-btn">Cancel</button>`;
        const dlBtn = footer.querySelector('#mod-modal-download-btn');
        if (dlBtn) dlBtn.addEventListener('click', () => { if (mod) startModuleDownload(mod); overlay.remove(); });
        const closeBtn = footer.querySelector('#mod-modal-close-btn');
        if (closeBtn) closeBtn.addEventListener('click', () => overlay.remove());
      }
    }
  }
}

// Global listener for real-time state changes
if (typeof window !== 'undefined' && !window.__moduleStateListenerRegistered) {
  window.__moduleStateListenerRegistered = true;
  window.addEventListener('module-state-changed', (e) => {
    if (e.detail && e.detail.moduleId) {
      updateModuleCardDOM(e.detail.moduleId, e.detail.state, e.detail.percent);
    }
  });
}
