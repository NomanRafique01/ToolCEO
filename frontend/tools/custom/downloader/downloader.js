/**
 * tools/custom/downloader/downloader.js
 *
 * Clean drop-zone link downloader for ToolCEO Custom Tools.
 * Supports YouTube, Instagram, TikTok, X, and 1,000+ sites via yt-dlp + aria2c.
 */

import { getActiveTool, setBgJob, getBgJob, syncBgJobBar, clearBgJob } from '../../../scripts/toolstate.js';
import { pushNotification } from '../../../scripts/notificationStore.js';
import { showProgress, showScanProgress, updateProgress, showError, resetZoneContent, escHtml } from '../../shared/progress.js';

const BACKEND = 'http://127.0.0.1:8765';
const DIR_STORAGE_KEY = 'toolceo_downloader_dir';

const VIDEO_CONTAINERS = ['mp4', 'mkv', 'webm'];
const AUDIO_FORMATS = ['mp3', 'm4a', 'flac', 'wav', 'opus', 'aac', 'ogg'];
const AUDIO_BITRATES = ['320', '256', '192', '128'];
const QUALITY_PROBE_TIMEOUT_MS = 18000;
const FORMAT_DISCOVERY_TIMEOUT_MS = 35000;
const DOWNLOAD_CARD_FALLBACK_MS = 1200;
const PROBE_LABELS = [
  'Searching your video…',
  'Connecting to source…',
  'Fetching media details…',
  'Checking available qualities…',
  'Almost there…',
];

let _savedDir = localStorage.getItem(DIR_STORAGE_KEY) || '';
let _probedInfo = null;
let _mode = 'video';
let _selectedQuality = '';
let _selectedBitrate = '320';
let _selectedFormat = 'mp4';
let _activeProbe = null;
let _onScanCancelled = null;
let _onDocClick = null;

function _cancelActiveProbe() {
  if (!_activeProbe) return;
  _activeProbe.cancelled = true;
  if (_activeProbe.timer) clearInterval(_activeProbe.timer);
  if (_activeProbe.finishTimer) clearTimeout(_activeProbe.finishTimer);
  try { _activeProbe.controller.abort(); } catch { /* ignore */ }
  _activeProbe = null;
}

function _qualityLabel(q) {
  if (q === '4320') return '8K (4320p)';
  if (q === '2160') return '4K (2160p)';
  if (q === '1440') return '2K (1440p)';
  return `${q}p`;
}

function _normalizeGuestInfo(info) {
  const cleanTitle = (info?.title || 'video').replace(/[<>:"/\\|?*]+/g, '_').trim() || 'video';
  return {
    ...info,
    stream_ready: info?.stream_ready !== false,
    default_filename: cleanTitle.slice(0, 120),
    duration_str: info?.duration
      ? `${Math.floor(info.duration / 60)}:${String(info.duration % 60).padStart(2, '0')}`
      : '',
  };
}

function _buildCustomDropdown(id, options, selectedValue) {
  const active = options.find((o) => o.value === selectedValue) || options[0];
  return `
    <div class="dlr-dropdown" id="${id}" data-value="${escHtml(active?.value || '')}">
      <button type="button" class="dlr-dropdown-trigger" aria-haspopup="listbox" aria-expanded="false">
        <span class="dlr-dropdown-label">${escHtml(active?.label || '')}</span>
        <svg class="dlr-dropdown-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6"/>
        </svg>
      </button>
      <div class="dlr-dropdown-menu" role="listbox">
        ${options.map((opt) => {
          const isSel = opt.value === active?.value;
          return `
            <button type="button" class="dlr-dropdown-item${isSel ? ' is-selected' : ''}" role="option" data-value="${escHtml(opt.value)}" aria-selected="${isSel}">
              <span class="dlr-dropdown-item-text">${escHtml(opt.label)}</span>
              <svg class="dlr-dropdown-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 6 9 17l-5-5"/>
              </svg>
            </button>`;
        }).join('')}
      </div>
    </div>`;
}

async function _ensureDefaultDir() {
  if (_savedDir) return _savedDir;
  try {
    const res = await fetch(`${BACKEND}/api/custom/downloader/default-dir`);
    const json = await res.json();
    if (json?.ok && json.path) {
      _savedDir = json.path;
      return _savedDir;
    }
  } catch { /* ignore */ }
  return '';
}

export function removeDownloaderPanel() {
  _cancelActiveProbe();
  if (_onScanCancelled) {
    document.removeEventListener('progress-cancelled', _onScanCancelled);
    _onScanCancelled = null;
  }
  if (_onDocClick) {
    document.removeEventListener('click', _onDocClick);
    _onDocClick = null;
  }
  const zone = document.getElementById('drop-zone');
  if (!zone) return;
  zone.classList.remove('drop-zone--downloader');
  zone.querySelectorAll('.dlr-stage, .dlr-done-card, .dlr-progress-card').forEach((el) => el.remove());
}

function _formatMB(bytes) {
  const b = Number(bytes || 0);
  if (!b || b <= 0) return '0.0 MB';
  const mb = b / (1024 * 1024);
  if (mb >= 1000) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function _formatSpeed(bps) {
  const v = Number(bps || 0);
  if (!v || v <= 0) return '0.0 MB/s';
  const mbps = v / (1024 * 1024);
  if (mbps >= 1) return `${mbps.toFixed(1)} MB/s`;
  const kbps = v / 1024;
  return `${Math.round(kbps)} KB/s`;
}

function _mountLinearProgress(zone, filename, color, toolId) {
  resetZoneContent(zone);
  zone.classList.add('drop-zone--downloader', 'dz-state-processing');
  const card = document.createElement('div');
  card.className = 'dlr-progress-card is-connecting';
  card.dataset.toolId = toolId || 'downloader';
  card.style.setProperty('--dlr-color', color || '#38BDF8');
  card.innerHTML = `
    <div class="dlr-prog-head">
      <div class="dlr-prog-file-wrap">
        <span class="dlr-prog-status-pill" id="dlr-prog-phase">
          <span class="dlr-prog-connect-ring" aria-hidden="true"></span>
          <span id="dlr-prog-phase-text">Connecting</span>
        </span>
        <div class="dlr-prog-filename" title="${escHtml(filename)}">${escHtml(filename)}</div>
      </div>
      <div class="dlr-prog-pct" id="dlr-prog-pct">5%</div>
    </div>

    <div class="dlr-prog-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="5" id="dlr-prog-track">
      <div class="dlr-prog-fill" id="dlr-prog-fill" style="width:5%"></div>
    </div>

    <div class="dlr-prog-footer">
      <div class="dlr-prog-stats">
        <span class="dlr-prog-stat" id="dlr-prog-mb">0.0 MB</span>
        <span class="dlr-prog-dot" aria-hidden="true">•</span>
        <span class="dlr-prog-stat dlr-prog-speed" id="dlr-prog-speed">Preparing download…</span>
      </div>
      <div class="dlr-prog-controls">
        <button type="button" class="dlr-prog-btn dlr-prog-btn--pause" id="dlr-pause-btn">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>
          </svg>
          <span>Pause</span>
        </button>
        <button type="button" class="dlr-prog-btn dlr-prog-btn--stop" id="dlr-stop-btn">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="5" y="5" width="14" height="14" rx="2"/>
          </svg>
          <span>Stop</span>
        </button>
      </div>
    </div>
  `;
  card.addEventListener('click', (e) => e.stopPropagation());
  zone.appendChild(card);

  return {
    card,
    phaseEl: card.querySelector('#dlr-prog-phase-text'),
    pctEl: card.querySelector('#dlr-prog-pct'),
    trackEl: card.querySelector('#dlr-prog-track'),
    fillEl: card.querySelector('#dlr-prog-fill'),
    mbEl: card.querySelector('#dlr-prog-mb'),
    speedEl: card.querySelector('#dlr-prog-speed'),
    pauseBtn: card.querySelector('#dlr-pause-btn'),
    stopBtn: card.querySelector('#dlr-stop-btn'),
  };
}

export function showDownloaderDoneCard(zone, filename, destinationDir, color, onReset, toolId) {
  const active = getActiveTool();
  if (!active || (toolId && active.id !== toolId)) return;

  resetZoneContent(zone);
  removeDownloaderPanel();
  zone.classList.add('dz-state-done');

  const card = document.createElement('div');
  card.className = 'dlr-done-card';
  card.style.setProperty('--dlr-color', color || '#38BDF8');
  card.innerHTML = `
    <div class="dlr-done-icon" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20 6 9 17l-5-5"/>
      </svg>
    </div>
    <div class="dlr-done-title">Download Complete</div>
    <div class="dlr-done-file">${escHtml(filename || 'media')}</div>
    ${destinationDir ? `<div class="dlr-done-dir">${escHtml(destinationDir)}</div>` : ''}
    <div class="dlr-done-actions">
      ${destinationDir ? '<button type="button" class="dlr-download-btn" id="dlr-open-folder-btn">Open Folder</button>' : ''}
      <button type="button" class="dlr-reset-link-btn" id="dlr-another-btn">Download Another</button>
    </div>
  `;

  card.addEventListener('click', (e) => e.stopPropagation());

  const openBtn = card.querySelector('#dlr-open-folder-btn');
  if (openBtn && destinationDir) {
    openBtn.addEventListener('click', () => {
      const sep = destinationDir.includes('\\') ? '\\' : '/';
      const fullPath = filename ? `${destinationDir.replace(/[\\/]+$/, '')}${sep}${filename}` : destinationDir;
      if (window.electronAPI?.showItemInFolder) {
        window.electronAPI.showItemInFolder(fullPath);
      } else if (window.electronAPI?.openPath) {
        window.electronAPI.openPath(destinationDir);
      }
    });
  }

  const anotherBtn = card.querySelector('#dlr-another-btn');
  if (anotherBtn) {
    anotherBtn.addEventListener('click', () => {
      if (typeof onReset === 'function') onReset();
    });
  }

  zone.appendChild(card);
}

export function openDownloaderUI(zone, tool) {
  if (!zone || !tool) return;
  removeDownloaderPanel();
  resetZoneContent(zone);

  // A new downloader session must not inherit a quality selected for a
  // previous video or mode.
  _probedInfo = null;
  _mode = 'video';
  _selectedQuality = '';
  _selectedBitrate = '320';
  _selectedFormat = 'mp4';

  const color = tool.color || '#38BDF8';
  zone.classList.add('drop-zone--downloader');

  const stage = document.createElement('div');
  stage.className = 'dlr-stage';
  stage.style.setProperty('--dlr-color', color);
  stage.innerHTML = `
    <div class="dlr-head">
      <div class="dlr-head-left">
        <div class="dlr-head-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none">
            <path d="M8 2v8M5 7.5 8 10.5l3-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M2.5 11.5v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
        </div>
        <div>
          <div class="dlr-head-title">Paste Media Link</div>
          <div class="dlr-head-sub">YouTube, Instagram, TikTok, X &amp; 1,000+ websites</div>
        </div>
      </div>
      <div class="dlr-head-actions" id="dlr-head-actions" style="display:none">
        <button type="button" class="dlr-reset-link-btn" id="dlr-clear-btn">New Link</button>
        <button type="button" class="dlr-cross-btn" id="dlr-cross-btn" title="Clear and paste a new link" aria-label="Clear and paste a new link">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
          </svg>
        </button>
      </div>
    </div>

    <div class="dlr-url-row">
      <input type="url" class="dlr-url-input" id="dlr-url-input"
             placeholder="Paste video or audio link here (https://...)"
             autocomplete="off" spellcheck="false" />
      <button type="button" class="dlr-paste-btn" id="dlr-paste-btn" title="Paste from clipboard">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="9" y="9" width="13" height="13" rx="2"/>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        </svg>
        <span>Paste</span>
      </button>
      <button type="button" class="dlr-search-btn" id="dlr-search-btn">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8"/>
          <path d="m21 21-4.3-4.3"/>
        </svg>
        <span>Search</span>
      </button>
    </div>

    <div class="dlr-status-msg" id="dlr-status-msg" style="display:none"></div>
    <div class="dlr-details" id="dlr-details" style="display:none"></div>
  `;

  stage.addEventListener('click', (e) => e.stopPropagation());
  zone.appendChild(stage);

  const urlInput    = stage.querySelector('#dlr-url-input');
  const pasteBtn    = stage.querySelector('#dlr-paste-btn');
  const searchBtn   = stage.querySelector('#dlr-search-btn');
  const headActions = stage.querySelector('#dlr-head-actions');
  const clearBtn    = stage.querySelector('#dlr-clear-btn');
  const crossBtn    = stage.querySelector('#dlr-cross-btn');
  const statusEl    = stage.querySelector('#dlr-status-msg');
  const detailsEl   = stage.querySelector('#dlr-details');

  let currentDir = _savedDir;
  if (!currentDir) {
    _ensureDefaultDir().then((resolved) => {
      if (!resolved || getActiveTool()?.id !== tool.id || !stage.isConnected) return;
      currentDir = resolved;
      const dirEl = detailsEl.querySelector('#dlr-dir-text');
      if (dirEl && dirEl.textContent === 'Downloads') {
        dirEl.textContent = resolved;
        dirEl.title = resolved;
      }
    });
  }

  const setStatus = (msg) => {
    if (!msg) {
      statusEl.style.display = 'none';
      statusEl.textContent = '';
    } else {
      statusEl.style.display = '';
      statusEl.textContent = msg;
    }
  };

  const renderDetails = (info) => {
    _probedInfo = info;
    if (headActions) headActions.style.display = 'flex';
    detailsEl.style.display = '';

    const rawQualities = (info.video_qualities || []).filter((q) => q && q !== 'best');
    // Only show heights actually returned by the source. While the inventory
    // is loading, keep the quality control as a skeleton instead of inventing
    // a 720p or "best" option.
    const qualities = rawQualities;
    const isAudio = _mode === 'audio';
    const qualityError = info.quality_error || '';
    const isProbingControls = !qualityError && info.stream_ready === false && !qualities.length;
    const cardReady = isAudio
      ? (info.stream_ready !== false || Boolean(qualityError))
      : (info.stream_ready !== false && qualities.length > 0);
    const animateHierarchy = cardReady && !info._revealedOnce;
    if (animateHierarchy) info._revealedOnce = true;
    const revealCls = (delayMs) => (animateHierarchy ? ` dlr-reveal-item" style="--dlr-reveal-delay:${delayMs}ms` : '"');

    if (qualities.length && !qualities.includes(_selectedQuality)) {
      _selectedQuality = qualities[0];
    }
    if (!qualities.length) _selectedQuality = '';
    const formatList = isAudio ? AUDIO_FORMATS : VIDEO_CONTAINERS;
    if (!formatList.includes(_selectedFormat)) {
      _selectedFormat = isAudio ? 'mp3' : 'mp4';
    }
    if (!AUDIO_BITRATES.includes(_selectedBitrate)) {
      _selectedBitrate = '320';
    }

    const qualityOptions = isAudio
      ? AUDIO_BITRATES.map((b) => ({ value: b, label: `${b} kbps` }))
      : qualities.map((q) => ({ value: q, label: _qualityLabel(q) }));
    const formatOptions = formatList.map((f) => ({ value: f, label: f.toUpperCase() }));

    detailsEl.innerHTML = `
      <div class="dlr-media-preview">
        <div class="dlr-thumb-box">
          ${info.thumbnail
            ? `<img src="${escHtml(info.thumbnail)}" alt="Thumbnail" referrerpolicy="no-referrer"/>`
            : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="5 3 19 12 5 21 5 3"/></svg>`}
        </div>
        <div class="dlr-media-meta">
          <div class="dlr-media-title" title="${escHtml(info.title)}">${escHtml(info.title)}</div>
          <div class="dlr-media-badges">
            <span class="dlr-badge">${escHtml(info.extractor || 'Web')}</span>
            ${info.duration_str ? `<span class="dlr-badge dlr-badge--muted">${escHtml(info.duration_str)}</span>` : ''}
            ${info.uploader ? `<span class="dlr-badge dlr-badge--muted">${escHtml(info.uploader)}</span>` : ''}
          </div>
        </div>
      </div>

      <div class="dlr-controls-grid">
        <div class="dlr-field${revealCls(0)}>
          <span class="dlr-field-label">Type</span>
          ${isProbingControls
            ? `<div class="dlr-skel-segmented" style="--dlr-skel-delay:0ms" aria-label="Loading media types">
                <span class="dlr-skel-pill"></span>
                <span class="dlr-skel-pill"></span>
              </div>`
            : `<div class="dlr-mode-switch" role="tablist">
                <button type="button" class="dlr-mode-btn${!isAudio ? ' is-active' : ''}" data-mode="video">Video</button>
                <button type="button" class="dlr-mode-btn${isAudio ? ' is-active' : ''}" data-mode="audio">Audio</button>
              </div>`}
        </div>

        <div class="dlr-field${revealCls(85)}>
          <span class="dlr-field-label">${isAudio ? 'Audio Quality' : 'Video Quality'}</span>
          ${cardReady
            ? _buildCustomDropdown('dlr-quality-dropdown', qualityOptions, isAudio ? _selectedBitrate : _selectedQuality)
            : qualityError
              ? `<div class="dlr-quality-error" role="status">
                  <span>${escHtml(qualityError)}</span>
                  <button type="button" class="dlr-quality-retry" id="dlr-quality-retry-btn">Retry</button>
                </div>`
              : `<div class="dlr-skel-select" style="--dlr-skel-delay:120ms" aria-label="Loading available qualities">
                  <span class="dlr-skel-bar"></span>
                  <span class="dlr-skel-chevron"></span>
                </div>`}
        </div>

        <div class="dlr-field${revealCls(170)}>
          <span class="dlr-field-label">Format</span>
          ${isProbingControls
            ? `<div class="dlr-skel-select" style="--dlr-skel-delay:240ms" aria-label="Loading output formats">
                <span class="dlr-skel-bar dlr-skel-bar--short"></span>
                <span class="dlr-skel-chevron"></span>
              </div>`
            : _buildCustomDropdown('dlr-format-dropdown', formatOptions, _selectedFormat)}
        </div>
      </div>

      <div class="dlr-save-row">
        <label class="dlr-field">
          <span class="dlr-field-label">Filename</span>
          <input type="text" class="dlr-input" id="dlr-filename-input"
                 value="${escHtml(info.default_filename || 'download')}" maxlength="120" spellcheck="false" />
        </label>

        <div class="dlr-field">
          <span class="dlr-field-label">Save Folder</span>
          <div class="dlr-dir-picker">
            <span class="dlr-dir-text" id="dlr-dir-text" title="${escHtml(currentDir || 'Downloads')}">${escHtml(currentDir || 'Downloads')}</span>
            <button type="button" class="dlr-dir-btn" id="dlr-dir-btn">Browse</button>
          </div>
        </div>

        <button type="button" class="dlr-download-btn${cardReady ? (animateHierarchy ? ' dlr-reveal-item dlr-download-btn--ready' : '') : ' is-loading'}" id="dlr-download-btn"${cardReady ? (animateHierarchy ? ' style="--dlr-reveal-delay:255ms"' : '') : ' style="--dlr-skel-delay:360ms" disabled'}>
          ${cardReady
            ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3v13M7 11l5 5 5-5"/><path d="M5 20h14"/>
              </svg>
              <span>Download</span>`
            : `<span class="dlr-download-skel-ring" aria-hidden="true"></span>
               <span class="dlr-download-skel-bars" aria-hidden="true">
                 <span class="dlr-download-skel-label">Preparing</span>
                 <span class="dlr-download-skel-dots"><i></i><i></i><i></i></span>
               </span>`}
        </button>
      </div>
    `;

    const closeAllDropdowns = (exceptEl = null) => {
      detailsEl.querySelectorAll('.dlr-dropdown.is-open').forEach((dd) => {
        if (dd !== exceptEl) {
          dd.classList.remove('is-open');
          dd.querySelector('.dlr-dropdown-trigger')?.setAttribute('aria-expanded', 'false');
        }
      });
    };

    const wireDropdown = (ddId, onSelect) => {
      const dd = detailsEl.querySelector(`#${ddId}`);
      if (!dd) return;
      const trigger = dd.querySelector('.dlr-dropdown-trigger');
      const labelEl = dd.querySelector('.dlr-dropdown-label');

      trigger?.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !dd.classList.contains('is-open');
        closeAllDropdowns(dd);
        dd.classList.toggle('is-open', willOpen);
        trigger.setAttribute('aria-expanded', String(willOpen));
      });

      dd.querySelectorAll('.dlr-dropdown-item').forEach((item) => {
        item.addEventListener('click', (e) => {
          e.stopPropagation();
          const val = item.dataset.value || '';
          dd.dataset.value = val;
          if (labelEl) {
            labelEl.textContent = item.querySelector('.dlr-dropdown-item-text')?.textContent || val;
          }
          dd.querySelectorAll('.dlr-dropdown-item').forEach((o) => {
            const sel = o === item;
            o.classList.toggle('is-selected', sel);
            o.setAttribute('aria-selected', String(sel));
          });
          closeAllDropdowns();
          onSelect(val);
        });
      });
    };

    wireDropdown('dlr-quality-dropdown', (val) => {
      if (isAudio) _selectedBitrate = val;
      else _selectedQuality = val;
    });

    wireDropdown('dlr-format-dropdown', (val) => {
      _selectedFormat = val;
    });

    if (_onDocClick) document.removeEventListener('click', _onDocClick);
    _onDocClick = () => closeAllDropdowns();
    document.addEventListener('click', _onDocClick);

    detailsEl.querySelectorAll('.dlr-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        _mode = btn.dataset.mode === 'audio' ? 'audio' : 'video';
        _selectedFormat = _mode === 'audio' ? 'mp3' : 'mp4';
        renderDetails(info);
      });
    });

    detailsEl.querySelector('#dlr-dir-btn')?.addEventListener('click', async () => {
      if (!window.electronAPI?.selectDirectory) return;
      const picked = await window.electronAPI.selectDirectory({
        title: 'Select Download Folder',
        defaultPath: currentDir || undefined,
        buttonLabel: 'Select Folder',
      });
      if (picked) {
        currentDir = picked;
        _savedDir = picked;
        localStorage.setItem(DIR_STORAGE_KEY, picked);
        const dirEl = detailsEl.querySelector('#dlr-dir-text');
        if (dirEl) {
          dirEl.textContent = picked;
          dirEl.title = picked;
        }
      }
    });

    detailsEl.querySelector('#dlr-quality-retry-btn')?.addEventListener('click', () => {
      const retryLink = urlInput.value.trim();
      if (retryLink) runProbe(retryLink);
    });

    detailsEl.querySelector('#dlr-download-btn')?.addEventListener('click', () => {
      if (!cardReady) return;
      const nameIn = detailsEl.querySelector('#dlr-filename-input');

      const outFormat = _selectedFormat || (isAudio ? 'mp3' : 'mp4');
      const quality   = !isAudio ? (_selectedQuality || qualities[0] || '') : 'best';
      const bitrate   = isAudio ? (_selectedBitrate || '320') : '320';
      const filename  = (nameIn?.value || '').trim() || info.default_filename || 'download';

      _startMediaDownload({
        url: info.url || urlInput.value.trim(),
        mode: _mode,
        quality,
        format: outFormat,
        bitrate,
        outputDir: currentDir,
        filename,
        cookiesFile: info.cookies_file || null,
        poToken: info.po_token || null,
        visitorData: info.visitor_data || null,
        directStreams: info.direct_streams || null,
        sabrBridgeUrl: info.sabr_bridge_url || null,
        tool,
        zone,
      });
    });
  };

  const refreshDetailsFromFullInfo = (info, previousDefaultFilename) => {
    // If the fast metadata card has not rendered yet, completeProbe will use
    // the enriched object directly and avoid a second render.
    if (detailsEl.style.display === 'none') return;

    const filenameInput = detailsEl.querySelector('#dlr-filename-input');
    const currentFilename = filenameInput?.value || '';
    const preserveFilename = currentFilename && currentFilename !== previousDefaultFilename;

    renderDetails(info);
    if (preserveFilename) {
      const refreshedInput = detailsEl.querySelector('#dlr-filename-input');
      if (refreshedInput) refreshedInput.value = currentFilename;
    }
  };

  const fetchQualityInfo = async (link, guestInfo, probe) => {
    const controller = new AbortController();
    const abortFromProbe = () => controller.abort();
    const timeout = setTimeout(() => controller.abort(), QUALITY_PROBE_TIMEOUT_MS);
    probe.controller.signal.addEventListener('abort', abortFromProbe, { once: true });

    try {
      const res = await fetch(`${BACKEND}/api/custom/downloader/info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: link,
          cookies_file: guestInfo?.cookies_file || null,
          po_token: guestInfo?.po_token || null,
          visitor_data: guestInfo?.visitor_data || null,
        }),
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      return res.ok ? json : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
      probe.controller.signal.removeEventListener('abort', abortFromProbe);
    }
  };

  const mergeQualityInfo = (info, sourceInfo, previousDefaultFilename) => {
    const qualities = [
      ...(info.video_qualities || []),
      ...(sourceInfo?.video_qualities || []),
    ]
      .filter((q) => q && q !== 'best')
      .map((q) => String(q))
      .filter((q, i, all) => all.indexOf(q) === i)
      .sort((a, b) => Number(b) - Number(a));

    if (!qualities.length) return false;

    const shouldSelectHighest = !info.video_qualities?.length || !_selectedQuality;
    info.video_qualities = qualities;
    info.quality_error = '';
    info.stream_ready = true;
    if (shouldSelectHighest && _mode === 'video') _selectedQuality = qualities[0];
    refreshDetailsFromFullInfo(info, previousDefaultFilename);
    return true;
  };

  const showQualityError = (info, previousDefaultFilename) => {
    if (info.video_qualities?.length) return;
    info.stream_ready = false;
    info.quality_error = 'Could not read the available video qualities.';
    refreshDetailsFromFullInfo(info, previousDefaultFilename);
  };

  const resetSearchBtn = () => {
    delete searchBtn.dataset.loading;
    searchBtn.disabled = !urlInput.value.trim();
    searchBtn.innerHTML = `
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
      </svg>
      <span>Search</span>`;
  };

  _onScanCancelled = (e) => {
    if (e.detail?.toolId && e.detail.toolId !== tool.id) return;
    _cancelActiveProbe();
    resetSearchBtn();
  };
  document.addEventListener('progress-cancelled', _onScanCancelled);

  const completeProbe = (probe, info) => {
    if (probe.timer) {
      clearInterval(probe.timer);
      probe.timer = null;
    }
    if (probe.cancelled || getActiveTool()?.id !== tool.id) return;

    showScanProgress(zone, color, 'We just got it!', tool.id);
    probe.finishTimer = setTimeout(() => {
      if (probe.cancelled || getActiveTool()?.id !== tool.id) return;
      if (_activeProbe === probe) _activeProbe = null;
      resetZoneContent(zone);
      renderDetails(info);
      resetSearchBtn();
    }, 300);
  };

  const runProbe = async (rawUrl) => {
    const link = (rawUrl ?? urlInput.value).trim();
    if (!link) {
      setStatus('Please paste a video or audio link first.');
      urlInput.focus();
      return;
    }

    _cancelActiveProbe();
    const probe = {
      cancelled: false,
      controller: new AbortController(),
      timer: null,
      finishTimer: null,
    };
    _activeProbe = probe;

    setStatus('');
    searchBtn.dataset.loading = 'true';
    searchBtn.disabled = true;
    searchBtn.innerHTML = '<span class="dlr-spinner"></span><span>Detecting…</span>';

    let labelIdx = 0;
    showScanProgress(zone, color, PROBE_LABELS[0], tool.id);
    probe.timer = setInterval(() => {
      if (probe.cancelled || getActiveTool()?.id !== tool.id) {
        clearInterval(probe.timer);
        probe.timer = null;
        return;
      }
      labelIdx = Math.min(labelIdx + 1, PROBE_LABELS.length - 1);
      showScanProgress(zone, color, PROBE_LABELS[labelIdx], tool.id);
    }, 2200);

    try {
      const isYouTube = /(?:youtube\.com|youtu\.be)\//i.test(link);
      if (isYouTube && window.electronAPI?.guestExtractMetadata) {
        // Render the lightweight oEmbed result immediately while extracting
        // signed streams in the background.
        const streamPromise = window.electronAPI.guestExtractMedia
          ? window.electronAPI.guestExtractMedia(link).catch(() => null)
          : null;
        // Start the backend inventory in parallel. It may succeed before the
        // guest player, and it must never make the UI wait a second time.
        const earlyQualityPromise = fetchQualityInfo(link, null, probe);
        const fastGuest = await window.electronAPI.guestExtractMetadata(link);
        if (probe.cancelled) return;
        if (fastGuest?.ok) {
          const info = _normalizeGuestInfo(fastGuest);
          completeProbe(probe, info);
          earlyQualityPromise.then((qualityInfo) => {
            if (probe.cancelled || !qualityInfo?.ok) return;
            mergeQualityInfo(info, qualityInfo, info.default_filename);
          });
          const timedStreamPromise = Promise.race([
            Promise.resolve(streamPromise || null),
            new Promise((resolve) => setTimeout(() => resolve(null), FORMAT_DISCOVERY_TIMEOUT_MS)),
          ]);
          timedStreamPromise.then(async (fullGuest) => {
            if (probe.cancelled) return;
            const previousDefaultFilename = info.default_filename;
            const existingQualities = Array.isArray(info.video_qualities) ? [...info.video_qualities] : [];

            if (fullGuest?.ok) {
              Object.assign(info, _normalizeGuestInfo(fullGuest));
              info.video_qualities = existingQualities;
              mergeQualityInfo(info, fullGuest, previousDefaultFilename);
            }

            // Prefer the already-running no-cookie probe. If guest extraction
            // captured a token and the first probe was rejected, retry once
            // with that token before showing a real error state.
            let qualityInfo = await earlyQualityPromise;
            if (!qualityInfo?.ok && fullGuest?.ok && (fullGuest.po_token || fullGuest.cookies_file)) {
              qualityInfo = await fetchQualityInfo(link, fullGuest, probe);
            }
            if (probe.cancelled) return;
            if (qualityInfo?.ok) mergeQualityInfo(info, qualityInfo, previousDefaultFilename);
            if (!info.video_qualities?.length) showQualityError(info, previousDefaultFilename);
          });
          return;
        }
        const finalizeGuestFallback = async (guest) => {
          const normalized = _normalizeGuestInfo(guest);
          if (!normalized.video_qualities?.length) {
            const qualityInfo = await fetchQualityInfo(link, guest, probe);
            if (probe.cancelled) return;
            if (qualityInfo?.ok && qualityInfo.video_qualities?.length) {
              normalized.video_qualities = qualityInfo.video_qualities;
              normalized.stream_ready = true;
            } else {
              normalized.stream_ready = false;
              normalized.quality_error = 'Could not read the available video qualities.';
            }
          }
          completeProbe(probe, normalized);
        };

        if (streamPromise) {
          const guest = await streamPromise;
          if (probe.cancelled) return;
          if (guest?.ok) {
            await finalizeGuestFallback(guest);
            return;
          }
        }
      } else if (isYouTube && window.electronAPI?.guestExtractMedia) {
        const guest = await window.electronAPI.guestExtractMedia(link);
        if (probe.cancelled) return;
        if (guest?.ok) {
          const normalized = _normalizeGuestInfo(guest);
          if (!normalized.video_qualities?.length) {
            const qualityInfo = await fetchQualityInfo(link, guest, probe);
            if (probe.cancelled) return;
            if (qualityInfo?.ok && qualityInfo.video_qualities?.length) {
              normalized.video_qualities = qualityInfo.video_qualities;
              normalized.stream_ready = true;
            } else {
              normalized.stream_ready = false;
              normalized.quality_error = 'Could not read the available video qualities.';
            }
          }
          completeProbe(probe, normalized);
          return;
        }
      }

      const res = await fetch(`${BACKEND}/api/custom/downloader/info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: link }),
        signal: probe.controller.signal,
      });
      let json = await res.json();
      if (probe.cancelled) return;
      if (!res.ok) {
        // Silent zero-login guest extraction fallback (no sign-in / no account prompt)
        if (json?.auth_required && window.electronAPI?.guestExtractMedia) {
          const guest = await window.electronAPI.guestExtractMedia(link);
          if (probe.cancelled) return;
          if (guest?.ok) {
            json = _normalizeGuestInfo(guest);
            completeProbe(probe, json);
            return;
          }
          throw new Error(guest?.error || json.detail || 'Could not detect media from this link.');
        }
        throw new Error(json.detail || `Server error ${res.status}`);
      }
      completeProbe(probe, json);
    } catch (err) {
      if (probe.timer) {
        clearInterval(probe.timer);
        probe.timer = null;
      }
      if (probe.cancelled || err?.name === 'AbortError') return;
      if (_activeProbe === probe) _activeProbe = null;
      resetZoneContent(zone);
      detailsEl.style.display = 'none';
      setStatus(err.message || 'Could not detect media from this link.');
      resetSearchBtn();
    }
  };

  pasteBtn.addEventListener('click', async () => {
    try {
      const text = (await navigator.clipboard.readText() || '').trim();
      if (!text) {
        setStatus('Clipboard is empty.');
        return;
      }
      urlInput.value = text;
      resetSearchBtn();
      urlInput.focus();
    } catch {
      setStatus('Clipboard access denied. Press Ctrl+V inside the link box.');
      urlInput.focus();
    }
  });

  searchBtn.addEventListener('click', () => runProbe());

  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runProbe();
    }
  });

  urlInput.addEventListener('paste', () => {
    setTimeout(() => {
      if (urlInput.value.trim()) {
        resetSearchBtn();
      }
    }, 30);
  });

  urlInput.addEventListener('input', () => {
    if (!searchBtn.dataset.loading) resetSearchBtn();
    if (!urlInput.value.trim()) setStatus('');
  });

  const resetToNewLink = () => {
    _cancelActiveProbe();
    _probedInfo = null;
    _mode = 'video';
    _selectedQuality = '';
    _selectedBitrate = '320';
    _selectedFormat = 'mp4';
    urlInput.value = '';
    detailsEl.style.display = 'none';
    detailsEl.innerHTML = '';
    if (headActions) headActions.style.display = 'none';
    setStatus('');
    resetSearchBtn();
    urlInput.focus();
  };

  clearBtn?.addEventListener('click', resetToNewLink);
  crossBtn?.addEventListener('click', resetToNewLink);

  resetSearchBtn();
  setTimeout(() => urlInput.focus(), 40);
}

async function _startMediaDownload({ url, mode, quality, format, bitrate, outputDir, filename, cookiesFile, poToken, visitorData, directStreams, sabrBridgeUrl, tool, zone }) {
  const color = tool.color || '#38BDF8';
  const earlyFilename = `${filename}.${format}`;

  removeDownloaderPanel();
  showScanProgress(zone, color, 'Starting download…', tool.id);

  let progUI = null;
  let currentJobId = null;
  let currentSse = null;
  let linearMountTimer = null;
  let isPaused = false;
  let isStopped = false;

  const clearLinearMountTimer = () => {
    if (linearMountTimer) {
      clearTimeout(linearMountTimer);
      linearMountTimer = null;
    }
  };

  const setPauseButtonState = (paused) => {
    isPaused = paused;
    if (!progUI) return;
    progUI.card.classList.toggle('is-paused', paused);
    if (!progUI.pauseBtn) return;
    progUI.pauseBtn.classList.toggle('dlr-prog-btn--resume', paused);
    progUI.pauseBtn.classList.toggle('dlr-prog-btn--pause', !paused);
    progUI.pauseBtn.innerHTML = paused
      ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
           <polygon points="6 4 20 12 6 20 6 4"/>
         </svg>
         <span>Resume</span>`
      : `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
           <rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>
         </svg>
         <span>Pause</span>`;
  };

  const clientJobKey = setBgJob({
    jobId: null,
    tool,
    filename: earlyFilename,
    progress: 5,
    state: 'submitting',
    sse: null,
    noSave: true,
    destinationDir: outputDir || '',
  });

  const stopDownload = (reopenUI = true) => {
    if (isStopped) return;
    isStopped = true;
    clearLinearMountTimer();
    document.removeEventListener('progress-cancelled', onScanCancel);
    if (currentSse) {
      try { currentSse.close(); } catch { /* ignore */ }
    }
    if (currentJobId) {
      fetch(`${BACKEND}/api/cancel/${currentJobId}`, { method: 'POST' }).catch(() => {});
      clearBgJob(currentJobId, true);
    } else {
      clearBgJob(clientJobKey, true);
    }
    if (!reopenUI) return;
    const activeTool = getActiveTool();
    if (activeTool?.id === 'downloader') {
      openDownloaderUI(zone, activeTool);
    } else {
      removeDownloaderPanel();
      resetZoneContent(zone);
    }
  };

  const onScanCancel = (e) => {
    if (e.detail?.toolId && e.detail.toolId !== tool.id) return;
    stopDownload(true);
  };
  document.addEventListener('progress-cancelled', onScanCancel);

  const ensureLinearProgressMounted = () => {
    if (progUI) return progUI;
    clearLinearMountTimer();
    document.removeEventListener('progress-cancelled', onScanCancel);
    progUI = _mountLinearProgress(zone, earlyFilename, color, tool.id);
    progUI.stopBtn?.addEventListener('click', () => stopDownload(true));
    progUI.pauseBtn?.addEventListener('click', async () => {
      if (!currentJobId || isStopped) return;
      progUI.pauseBtn.disabled = true;
      try {
        const endpoint = isPaused ? 'resume' : 'pause';
        const res = await fetch(`${BACKEND}/api/custom/downloader/${endpoint}/${currentJobId}`, { method: 'POST' });
        const json = await res.json().catch(() => null);
        if (res.ok && json) {
          const pausedNow = Boolean(json.paused);
          setPauseButtonState(pausedNow);
          if (progUI.phaseEl) progUI.phaseEl.textContent = pausedNow ? 'Paused' : 'Downloading';
          if (progUI.speedEl) progUI.speedEl.textContent = pausedNow ? 'Paused' : 'Resuming…';
        }
      } catch { /* ignore */ } finally {
        if (progUI?.pauseBtn) progUI.pauseBtn.disabled = false;
      }
    });
    return progUI;
  };

  // Never leave the user staring at the indeterminate ring while a slow
  // backend handshake is in flight. The card starts in its own Connecting
  // state and is populated with real progress as soon as events arrive.
  linearMountTimer = setTimeout(() => {
    linearMountTimer = null;
    if (!isStopped && !progUI) ensureLinearProgressMounted();
  }, DOWNLOAD_CARD_FALLBACK_MS);

  let jobId;
  let resolvedDir = outputDir || '';
  try {
    let resolvedBridgeUrl = sabrBridgeUrl || null;
    if (!resolvedBridgeUrl && /(?:youtube\.com|youtu\.be)\//i.test(url) && window.electronAPI?.getSabrBridgeUrl) {
      resolvedBridgeUrl = await window.electronAPI.getSabrBridgeUrl().catch(() => null);
    }
    const res = await fetch(`${BACKEND}/api/custom/downloader/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        mode,
        quality,
        format,
        bitrate,
        output_dir: outputDir || null,
        filename,
        cookies_file: cookiesFile || null,
        po_token: poToken || null,
        visitor_data: visitorData || null,
        direct_streams: directStreams || null,
        sabr_bridge_url: resolvedBridgeUrl || null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.detail || `Server error ${res.status}`);
    }
    jobId = json.job_id;
    currentJobId = jobId;
    resolvedDir = json.output_dir || resolvedDir;
  } catch (err) {
    if (isStopped) return;
    document.removeEventListener('progress-cancelled', onScanCancel);
    clearLinearMountTimer();
    removeDownloaderPanel();
    showError(zone, `Download failed: ${err.message}`, tool.id);
    clearBgJob(clientJobKey);
    return;
  }

  if (isStopped || !getBgJob(clientJobKey)) {
    fetch(`${BACKEND}/api/cancel/${jobId}`, { method: 'POST' }).catch(() => {});
    return;
  }

  const sse = new EventSource(`${BACKEND}/api/progress/${jobId}`);
  currentSse = sse;
  let lastPct = 5;

  setBgJob({
    jobId,
    tool,
    filename: earlyFilename,
    progress: 5,
    state: 'running',
    sse,
    noSave: true,
    destinationDir: resolvedDir,
  });

  // The API has accepted the job, so switch to the real download surface now
  // instead of waiting for the first byte/progress packet from the stream.
  ensureLinearProgressMounted();

  const updateLinearUI = (pct, data = {}) => {
    const ui = ensureLinearProgressMounted();
    const clamped = Math.max(5, Math.min(100, pct));
    if (ui.fillEl) ui.fillEl.style.width = `${clamped}%`;
    if (ui.pctEl) ui.pctEl.textContent = `${clamped}%`;
    if (ui.trackEl) ui.trackEl.setAttribute('aria-valuenow', String(clamped));

    const dlBytes = Number(data.downloaded_bytes || 0);
    const totBytes = Number(data.total_bytes || 0);
    const speedBps = Number(data.speed_bps || 0);
    const pausedNow = Boolean(data.paused);
    const phase = String(data.phase || '');

    if (pausedNow !== isPaused) {
      setPauseButtonState(pausedNow);
    }

    const isConnecting = !pausedNow && (!phase || phase === 'starting') && dlBytes <= 0 && clamped <= 5;
    ui.card.classList.toggle('is-connecting', isConnecting);

    if (ui.phaseEl) {
      if (pausedNow) ui.phaseEl.textContent = 'Paused';
      else if (phase === 'processing') ui.phaseEl.textContent = 'Finalizing';
      else if (phase === 'done') ui.phaseEl.textContent = 'Done';
      else if (isConnecting) ui.phaseEl.textContent = 'Connecting';
      else ui.phaseEl.textContent = 'Downloading';
    }

    if (ui.mbEl) {
      if (dlBytes > 0 && totBytes > 0) {
        ui.mbEl.textContent = `${_formatMB(dlBytes)} / ${_formatMB(totBytes)}`;
      } else if (dlBytes > 0) {
        ui.mbEl.textContent = _formatMB(dlBytes);
      } else if (totBytes > 0) {
        ui.mbEl.textContent = `0.0 MB / ${_formatMB(totBytes)}`;
      }
    }

    if (ui.speedEl) {
      if (pausedNow) ui.speedEl.textContent = 'Paused';
      else if (phase === 'processing') ui.speedEl.textContent = 'Merging audio & video…';
      else if (speedBps > 0) ui.speedEl.textContent = _formatSpeed(speedBps);
    }
  };

  sse.onmessage = (event) => {
    if (isStopped) return;
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    const { state, progress, error } = data;
    const rawPct = typeof progress === 'number' ? progress : lastPct;
    const pct = Math.max(lastPct, rawPct);
    lastPct = pct;

    const bg = getBgJob(jobId);
    if (bg && bg.jobId === jobId) {
      bg.progress = Math.max(5, Math.min(100, pct));
      bg.state = state === 'done' ? 'done' : (state === 'error' ? 'error' : 'running');
      if (data.filename) bg.filename = data.filename;
      if (data.destination_dir) bg.destinationDir = data.destination_dir;
      syncBgJobBar();
    }

    if (state === 'running' || state === 'pending') {
      const dlBytes = Number(data.downloaded_bytes || 0);
      const phase = String(data.phase || '');
      // The backend marks the transfer as downloading before the first chunk
      // arrives. Use that phase as the transition signal so the connecting
      // ring cannot remain visible while the real download is already active.
      const hasStarted = dlBytes > 0 || phase === 'downloading' || phase === 'processing' || pct > 5;
      if (!progUI && !hasStarted) {
        showScanProgress(zone, color, state === 'running' ? 'Connecting to stream…' : 'Starting download…', tool.id);
        return;
      }
      updateLinearUI(Math.max(5, Math.min(98, pct)), data);
      return;
    }

    document.removeEventListener('progress-cancelled', onScanCancel);
    clearLinearMountTimer();
    sse.close();

    if (state === 'done') {
      const finalName = data.filename || earlyFilename;
      const finalDir = data.destination_dir || resolvedDir;
      const onReset = () => {
        clearBgJob(jobId, true);
        const activeTool = getActiveTool();
        if (activeTool?.id === 'downloader') {
          openDownloaderUI(zone, activeTool);
        }
      };
      if (progUI) {
        updateLinearUI(100, { ...data, phase: 'done', paused: false });
        setTimeout(() => {
          showDownloaderDoneCard(zone, finalName, finalDir, color, onReset, tool.id);
        }, 220);
      } else {
        showDownloaderDoneCard(zone, finalName, finalDir, color, onReset, tool.id);
      }
      return;
    }

    if (state === 'error') {
      removeDownloaderPanel();
      showError(zone, error || 'Download failed. Please try again.', tool.id);
    }
  };

  sse.onerror = () => {
    if (isStopped) return;
    document.removeEventListener('progress-cancelled', onScanCancel);
    clearLinearMountTimer();
    sse.close();
    const bg = getBgJob(jobId);
    if (bg && bg.jobId === jobId && bg.state !== 'done') {
      bg.state = 'error';
      syncBgJobBar();
    }
    removeDownloaderPanel();
    showError(zone, 'Lost connection to backend. Is the server running?', tool.id);
  };
}
