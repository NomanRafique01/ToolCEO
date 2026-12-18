/**
 * tools/custom/downloader/downloader.js
 *
 * Clean drop-zone link downloader for ToolCEO Custom Tools.
 * Supports YouTube, Instagram, TikTok, X, and 1,000+ sites via yt-dlp + aria2c.
 */

import { getActiveTool, setBgJob, getBgJob, syncBgJobBar, clearBgJob } from '../../../scripts/toolstate.js';
import { pushNotification } from '../../../scripts/notificationStore.js';
import { showProgress, updateProgress, showError, resetZoneContent, escHtml } from '../../shared/progress.js';

const BACKEND = 'http://127.0.0.1:8765';
const DIR_STORAGE_KEY = 'toolceo_downloader_dir';

const VIDEO_CONTAINERS = ['mp4', 'mkv', 'webm'];
const AUDIO_FORMATS = ['mp3', 'm4a', 'flac', 'wav', 'opus', 'aac', 'ogg'];
const AUDIO_BITRATES = ['320', '256', '192', '128'];

let _savedDir = localStorage.getItem(DIR_STORAGE_KEY) || '';
let _probedInfo = null;
let _mode = 'video';

function _qualityLabel(q) {
  if (q === 'best') return 'Best Available';
  if (q === '2160') return '4K (2160p)';
  return `${q}p`;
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

    const qualities = info.video_qualities?.length ? info.video_qualities : ['best'];
    const isAudio = _mode === 'audio';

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

        <label class="dlr-field">
          <span class="dlr-field-label">${isAudio ? 'Audio Quality' : 'Video Quality'}</span>
          <select class="dlr-select" id="dlr-quality-select">
            ${isAudio
              ? AUDIO_BITRATES.map((b) => `<option value="${b}">${b} kbps</option>`).join('')
              : qualities.map((q) => `<option value="${escHtml(q)}">${escHtml(_qualityLabel(q))}</option>`).join('')}
          </select>
        </label>

        <label class="dlr-field">
          <span class="dlr-field-label">Format</span>
          <select class="dlr-select" id="dlr-format-select">
            ${(isAudio ? AUDIO_FORMATS : VIDEO_CONTAINERS)
              .map((f) => `<option value="${f}">${f.toUpperCase()}</option>`)
              .join('')}
          </select>
        </label>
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

    detailsEl.querySelectorAll('.dlr-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        _mode = btn.dataset.mode === 'audio' ? 'audio' : 'video';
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
      const qualSel = detailsEl.querySelector('#dlr-quality-select');
      const fmtSel  = detailsEl.querySelector('#dlr-format-select');
      const nameIn  = detailsEl.querySelector('#dlr-filename-input');

      const outFormat = fmtSel?.value || (_mode === 'audio' ? 'mp3' : 'mp4');
      const quality   = _mode === 'video' ? (qualSel?.value || 'best') : 'best';
      const bitrate   = _mode === 'audio' ? (qualSel?.value || '320') : '320';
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

  const runProbe = async (rawUrl) => {
    const link = (rawUrl ?? urlInput.value).trim();
    if (!link) {
      setStatus('Please paste a video or audio link first.');
      urlInput.focus();
      return;
    }

    setStatus('');
    searchBtn.disabled = true;
    searchBtn.innerHTML = '<span class="dlr-spinner"></span><span>Detecting…</span>';

    try {
      const isYouTube = /(?:youtube\.com|youtu\.be)\//i.test(link);
      if (isYouTube && window.electronAPI?.guestExtractMedia) {
        const guest = await window.electronAPI.guestExtractMedia(link);
        if (guest?.ok) {
          const cleanTitle = (guest.title || 'video').replace(/[<>:"/\\|?*]+/g, '_').trim() || 'video';
          renderDetails({
            ...guest,
            default_filename: cleanTitle.slice(0, 120),
            duration_str: guest.duration
              ? `${Math.floor(guest.duration / 60)}:${String(guest.duration % 60).padStart(2, '0')}`
              : '',
          });
          return;
        }
      }

      const res = await fetch(`${BACKEND}/api/custom/downloader/info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: link }),
      });
      let json = await res.json();
      if (!res.ok) {
        // Silent zero-login guest extraction fallback (no sign-in / no account prompt)
        if (json?.auth_required && window.electronAPI?.guestExtractMedia) {
          const guest = await window.electronAPI.guestExtractMedia(link);
          if (guest?.ok) {
            const cleanTitle = (guest.title || 'video').replace(/[<>:"/\\|?*]+/g, '_').trim() || 'video';
            json = {
              ...guest,
              default_filename: cleanTitle.slice(0, 120),
              duration_str: guest.duration
                ? `${Math.floor(guest.duration / 60)}:${String(guest.duration % 60).padStart(2, '0')}`
                : '',
            };
            renderDetails(json);
            return;
          }
          throw new Error(guest?.error || json.detail || 'Could not detect media from this link.');
        }
        throw new Error(json.detail || `Server error ${res.status}`);
      }
      renderDetails(json);
    } catch (err) {
      detailsEl.style.display = 'none';
      setStatus(err.message || 'Could not detect media from this link.');
    } finally {
      searchBtn.disabled = false;
      searchBtn.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
        </svg>
        <span>Search</span>`;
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
