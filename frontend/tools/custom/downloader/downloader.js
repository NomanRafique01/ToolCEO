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
  if (q === '2160') return '4K (2160p)';
  if (q === '1440') return '2K (1440p)';
  return `${q}p`;
}

function _normalizeGuestInfo(info) {
  const cleanTitle = (info?.title || 'video').replace(/[<>:"/\\|?*]+/g, '_').trim() || 'video';
  return {
    ...info,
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
  zone.querySelectorAll('.dlr-stage, .dlr-done-card').forEach((el) => el.remove());
}

export function showDownloaderDoneCard(zone, filename, destinationDir, color, onReset, toolId) {
  const active = getActiveTool();
  if (!active || (toolId && active.id !== toolId)) return;

  resetZoneContent(zone);
  removeDownloaderPanel();
  zone.classList.add('dz-state-done');

  const card = document.createElement('div');
  card.className = 'dlr-done-card';
  card.style.setProperty('--dlr-color', color || '#A78BFA');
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

export async function openDownloaderUI(zone, tool) {
  if (!zone || !tool) return;
  removeDownloaderPanel();
  resetZoneContent(zone);

  const color = tool.color || '#A78BFA';
  zone.classList.add('drop-zone--downloader');

  const dir = await _ensureDefaultDir();

  // Bail out if user switched tool while awaiting default dir
  if (getActiveTool()?.id !== tool.id) {
    zone.classList.remove('drop-zone--downloader');
    return;
  }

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
      <button type="button" class="dlr-reset-link-btn" id="dlr-clear-btn" style="display:none">New Link</button>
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

  const urlInput  = stage.querySelector('#dlr-url-input');
  const pasteBtn  = stage.querySelector('#dlr-paste-btn');
  const searchBtn = stage.querySelector('#dlr-search-btn');
  const clearBtn  = stage.querySelector('#dlr-clear-btn');
  const statusEl  = stage.querySelector('#dlr-status-msg');
  const detailsEl = stage.querySelector('#dlr-details');

  let currentDir = dir;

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
    clearBtn.style.display = '';
    detailsEl.style.display = '';

    const rawQualities = (info.video_qualities || []).filter((q) => q && q !== 'best');
    const qualities = rawQualities.length ? rawQualities : ['720', '480', '360'];
    const isAudio = _mode === 'audio';

    if (!qualities.includes(_selectedQuality)) {
      _selectedQuality = qualities[0];
    }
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
        <div class="dlr-field">
          <span class="dlr-field-label">Type</span>
          <div class="dlr-mode-switch" role="tablist">
            <button type="button" class="dlr-mode-btn${!isAudio ? ' is-active' : ''}" data-mode="video">Video</button>
            <button type="button" class="dlr-mode-btn${isAudio ? ' is-active' : ''}" data-mode="audio">Audio</button>
          </div>
        </div>

        <div class="dlr-field">
          <span class="dlr-field-label">${isAudio ? 'Audio Quality' : 'Video Quality'}</span>
          ${_buildCustomDropdown('dlr-quality-dropdown', qualityOptions, isAudio ? _selectedBitrate : _selectedQuality)}
        </div>

        <div class="dlr-field">
          <span class="dlr-field-label">Format</span>
          ${_buildCustomDropdown('dlr-format-dropdown', formatOptions, _selectedFormat)}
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

        <button type="button" class="dlr-download-btn" id="dlr-download-btn">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3v13M7 11l5 5 5-5"/><path d="M5 20h14"/>
          </svg>
          <span>Download</span>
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

    detailsEl.querySelector('#dlr-download-btn')?.addEventListener('click', () => {
      const nameIn = detailsEl.querySelector('#dlr-filename-input');

      const outFormat = _selectedFormat || (isAudio ? 'mp3' : 'mp4');
      const quality   = !isAudio ? (_selectedQuality || qualities[0]) : '720';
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
        tool,
        zone,
      });
    });
  };

  const resetSearchBtn = () => {
    searchBtn.disabled = false;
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
        // Render the lightweight oEmbed result immediately. In parallel, keep
        // extracting signed streams so they are ready by the time Download is
        // pressed; if not, the backend still has the URL fallback.
        const streamPromise = window.electronAPI.guestExtractMedia
          ? window.electronAPI.guestExtractMedia(link).catch(() => null)
          : null;
        const fastGuest = await window.electronAPI.guestExtractMetadata(link);
        if (probe.cancelled) return;
        if (fastGuest?.ok) {
          const info = _normalizeGuestInfo(fastGuest);
          completeProbe(probe, info);
          streamPromise?.then((fullGuest) => {
            if (!fullGuest?.ok || probe.cancelled) return;
            Object.assign(info, _normalizeGuestInfo(fullGuest));
          });
          return;
        }
        if (streamPromise) {
          const guest = await streamPromise;
          if (probe.cancelled) return;
          if (guest?.ok) {
            completeProbe(probe, _normalizeGuestInfo(guest));
            return;
          }
        }
      } else if (isYouTube && window.electronAPI?.guestExtractMedia) {
        const guest = await window.electronAPI.guestExtractMedia(link);
        if (probe.cancelled) return;
        if (guest?.ok) {
          completeProbe(probe, _normalizeGuestInfo(guest));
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
      runProbe(text);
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
      if (urlInput.value.trim()) runProbe();
    }, 30);
  });

  clearBtn.addEventListener('click', () => {
    _probedInfo = null;
    urlInput.value = '';
    detailsEl.style.display = 'none';
    detailsEl.innerHTML = '';
    clearBtn.style.display = 'none';
    setStatus('');
    urlInput.focus();
  });

  setTimeout(() => urlInput.focus(), 40);
}

async function _startMediaDownload({ url, mode, quality, format, bitrate, outputDir, filename, cookiesFile, poToken, visitorData, directStreams, tool, zone }) {
  const color = tool.color || '#A78BFA';
  const earlyFilename = `${filename}.${format}`;

  removeDownloaderPanel();
  showProgress(zone, 5, color, 'Downloading media…', tool.id);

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

  let jobId;
  let resolvedDir = outputDir || '';
  try {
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
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.detail || `Server error ${res.status}`);
    }
    jobId = json.job_id;
    resolvedDir = json.output_dir || resolvedDir;
  } catch (err) {
    showError(zone, `Download failed: ${err.message}`, tool.id);
    clearBgJob(clientJobKey);
    return;
  }

  if (!getBgJob(clientJobKey)) {
    fetch(`${BACKEND}/api/cancel/${jobId}`, { method: 'POST' }).catch(() => {});
    return;
  }

  const sse = new EventSource(`${BACKEND}/api/progress/${jobId}`);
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

  sse.onmessage = (event) => {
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
      updateProgress(zone, Math.max(5, Math.min(98, pct)), color, tool.id);
      return;
    }

    sse.close();

    if (state === 'done') {
      updateProgress(zone, 100, color, tool.id);
      const finalName = data.filename || earlyFilename;
      const finalDir = data.destination_dir || resolvedDir;
      const onReset = () => {
        clearBgJob(jobId, true);
        const activeTool = getActiveTool();
        if (activeTool?.id === 'downloader') {
          openDownloaderUI(zone, activeTool);
        }
      };
      setTimeout(() => {
        showDownloaderDoneCard(zone, finalName, finalDir, color, onReset, tool.id);
      }, 200);
      return;
    }

    if (state === 'error') {
      showError(zone, error || 'Download failed. Please try again.', tool.id);
    }
  };

  sse.onerror = () => {
    sse.close();
    const bg = getBgJob(jobId);
    if (bg && bg.jobId === jobId && bg.state !== 'done') {
      bg.state = 'error';
      syncBgJobBar();
    }
    showError(zone, 'Lost connection to backend. Is the server running?', tool.id);
  };
}
