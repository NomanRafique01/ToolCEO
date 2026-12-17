/**
 * tools/audio/audio_convert.js
 *
 * Shared handler for Audio cross-format conversion tools (e.g. MP3 -> WAV, FLAC, etc.).
 * Reuses the app's progress ring, SSE background job tracking, and drop-zone panel
 * styling while rendering a bespoke dark-studio Audio SVG thumbnail per tool color.
 *
 * Exports:
 *   handleAudioFilePicked(file, toolId) - call when an audio file is picked/dropped
 *   removeAudioPanel()                  - teardown on tool change / reset
 *   AUDIO_TOOL_IDS                      - Set of supported audio conversion tool IDs
 */

import { getActiveTool, setBgJob, getBgJob, syncBgJobBar, clearBgJob } from '../../scripts/toolstate.js';
import { pushNotification } from '../../scripts/notificationStore.js';
import {
  showScanProgress,
  showProgress,
  updateProgress,
  resetZoneContent,
  showDownload,
  showError,
} from '../shared/progress.js';

const BACKEND = 'http://127.0.0.1:8765';

const FORMAT_EXTS = {
  mp3:  ['.mp3'],
  wav:  ['.wav'],
  flac: ['.flac'],
  aac:  ['.aac'],
  ogg:  ['.ogg'],
  m4a:  ['.m4a'],
  opus: ['.opus'],
  wma:  ['.wma'],
};

export const AUDIO_TOOL_IDS = new Set([
  'audio-mp3-to-wav',
  'audio-mp3-to-flac',
  'audio-mp3-to-aac',
  'audio-mp3-to-ogg',
  'audio-mp3-to-m4a',
  'audio-mp3-to-opus',
  'audio-mp3-to-wma',
]);

let _audioFile     = null;
let _audioBaseName = '';
let _audioToolId   = '';

function _esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _fmt(bytes) {
  if (bytes < 1024)        return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Parse "audio-mp3-to-wav" -> { src: "mp3", dst: "wav" } */
function _parseToolId(toolId) {
  const m = /^audio-([a-z0-9]+)-to-([a-z0-9]+)$/i.exec(toolId || '');
  return m ? { src: m[1].toLowerCase(), dst: m[2].toLowerCase() } : { src: 'mp3', dst: 'wav' };
}

function _validExt(file, toolId) {
  const { src } = _parseToolId(toolId);
  const exts = FORMAT_EXTS[src] || [];
  const name = (file.name || '').toLowerCase();
  return exts.some((e) => name.endsWith(e));
}

/**
 * Unique dark-studio Audio SVG thumbnail tailored to the active tool card's
 * accent color and source -> target format pair.
 */
function _buildAudioThumbSvg(src, dst, color) {
  const srcLabel = src.toUpperCase();
  const dstLabel = dst.toUpperCase();
  return `<svg class="dz-ebook-thumb-icon" viewBox="0 0 90 116" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="audBg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0d1f1c"/>
        <stop offset="100%" stop-color="#071210"/>
      </linearGradient>
      <radialGradient id="audGlow" cx="50%" cy="38%" r="48%">
        <stop offset="0%" stop-color="${color}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
      </radialGradient>
    </defs>

    <!-- Studio card background -->
    <rect x="0" y="0" width="90" height="116" fill="url(#audBg)"/>
    <rect x="0" y="0" width="90" height="116" fill="url(#audGlow)"/>

    <!-- Top accent bar -->
    <rect x="0" y="0" width="90" height="4" fill="${color}"/>

    <!-- Vinyl / audio disc emblem -->
    <circle cx="45" cy="40" r="21" fill="#0a1614" stroke="${color}" stroke-width="1.6" stroke-opacity="0.9"/>
    <circle cx="45" cy="40" r="15" fill="none" stroke="${color}" stroke-width="0.7" stroke-opacity="0.35"/>
    <circle cx="45" cy="40" r="10" fill="none" stroke="${color}" stroke-width="0.7" stroke-opacity="0.25"/>
    <circle cx="45" cy="40" r="5" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.2"/>
    <circle cx="45" cy="40" r="1.8" fill="${color}"/>

    <!-- Equalizer waveform bars -->
    <rect x="17" y="72" width="3.5" height="9"  rx="1.75" fill="${color}" fill-opacity="0.55"/>
    <rect x="24" y="68" width="3.5" height="17" rx="1.75" fill="${color}" fill-opacity="0.8"/>
    <rect x="31" y="70" width="3.5" height="13" rx="1.75" fill="${color}" fill-opacity="0.65"/>
    <rect x="38" y="66" width="3.5" height="21" rx="1.75" fill="${color}"/>
    <rect x="45" y="69" width="3.5" height="15" rx="1.75" fill="${color}" fill-opacity="0.85"/>
    <rect x="52" y="67" width="3.5" height="19" rx="1.75" fill="${color}" fill-opacity="0.9"/>
    <rect x="59" y="71" width="3.5" height="11" rx="1.75" fill="${color}" fill-opacity="0.65"/>
    <rect x="66" y="73" width="3.5" height="7"  rx="1.75" fill="${color}" fill-opacity="0.5"/>

    <!-- Format conversion badge -->
    <rect x="10" y="93" width="70" height="15" rx="7.5" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="0.9" stroke-opacity="0.65"/>
    <text x="45" y="101" font-family="Arial,sans-serif" font-size="8.2" font-weight="bold"
          fill="#ffffff" text-anchor="middle" dominant-baseline="middle" letter-spacing="0.4">${srcLabel} &#x2192; ${dstLabel}</text>
  </svg>`;
}

export function removeAudioPanel() {
  const panel = document.getElementById('audio-settings-panel');
  if (panel) panel.remove();

  const zone = document.getElementById('drop-zone');
  if (zone) {
    const thumb = zone.querySelector('.dz-ebook-thumb-wrap');
    if (thumb) thumb.remove();
    zone.classList.remove('dz-has-ebook-thumb');
  }

  _audioFile     = null;
  _audioBaseName = '';
  _audioToolId   = '';
}

function _showThumb(zone, file, color) {
  const old = zone.querySelector('.dz-ebook-thumb-wrap');
  if (old) old.remove();

  const { src, dst } = _parseToolId(_audioToolId);
  const wrap = document.createElement('div');
  wrap.className = 'dz-ebook-thumb-wrap';
  wrap.style.setProperty('--eb-color', color);
  wrap.innerHTML = `
    <div class="dz-ebook-thumb-card">
      <div class="dz-ebook-thumb-frame" style="border:2px solid ${color};box-shadow:0 4px 18px rgba(0,0,0,0.45)">
        ${_buildAudioThumbSvg(src, dst, color)}
      </div>
      <button class="dz-ebook-thumb-remove" title="Remove file"
              aria-label="Remove file">&#x2715;</button>
    </div>
    <span class="dz-ebook-thumb-name">${_esc(file.name)}</span>
    <span class="dz-ebook-thumb-size">${_fmt(file.size)}</span>`;

  zone.classList.add('dz-has-ebook-thumb');
  zone.appendChild(wrap);

  wrap.querySelector('.dz-ebook-thumb-remove').addEventListener('click', (e) => {
    e.stopPropagation();
    removeAudioPanel();
    resetZoneContent(zone);
    import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
      const t = getActiveTool();
      if (t && _updateDropZoneForTool) _updateDropZoneForTool(t);
    }).catch(() => {});
  });
}

function _showSettingsPanel(fileSize, color) {
  const existing = document.getElementById('audio-settings-panel');
  if (existing) existing.remove();

  const heroCard = document.querySelector('.hero-card');
  if (!heroCard) return;

  const { dst } = _parseToolId(_audioToolId);
  const label = getActiveTool() ? getActiveTool().label : `Convert to ${dst.toUpperCase()}`;

  const panel = document.createElement('div');
  panel.id        = 'audio-settings-panel';
  panel.className = 'eb-panel';
  panel.style.setProperty('--eb-color', color);

  panel.innerHTML = `
    <div class="eb-header">
      <span class="eb-header-badge">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <line x1="8"  y1="2" x2="8"  y2="14" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>
          <line x1="5"  y1="4" x2="5"  y2="12" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>
          <line x1="11" y1="4" x2="11" y2="12" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>
          <line x1="2"  y1="6" x2="2"  y2="10" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>
          <line x1="14" y1="6" x2="14" y2="10" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <span class="eb-header-text">
          <strong>${_fmt(fileSize)}</strong>
        </span>
      </span>
      <button class="eb-change-btn" id="audio-change-btn" title="Pick a different file">
        Change file
      </button>
    </div>

    <div class="eb-actions">
      <input class="eb-filename-input" id="audio-filename-input"
             type="text" placeholder="Output filename (optional)"
             maxlength="120" spellcheck="false"/>
      <span class="eb-filename-ext">.${dst}</span>
      <button class="eb-submit-btn" id="audio-submit-btn">${label}</button>
    </div>`;

  heroCard.appendChild(panel);
  requestAnimationFrame(() => panel.classList.add('eb-panel--visible'));

  const filenameInput = panel.querySelector('#audio-filename-input');
  if (filenameInput && _audioBaseName) filenameInput.value = _audioBaseName;

  panel.querySelector('#audio-change-btn').addEventListener('click', () => {
    const tool = getActiveTool();
    removeAudioPanel();
    const zone = document.getElementById('drop-zone');
    resetZoneContent(zone);
    if (tool) {
      import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
        if (_updateDropZoneForTool) _updateDropZoneForTool(tool);
      }).catch(() => {});
    }
  });

  panel.querySelector('#audio-submit-btn').addEventListener('click', () => {
    if (!_audioFile) return;
    const nameEl  = panel.querySelector('#audio-filename-input');
    const outName = (nameEl ? nameEl.value.trim() : '') || _audioBaseName;
    document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    _submitConvert(_audioFile, outName);
  });
}

export async function handleAudioFilePicked(file, toolId) {
  if (!file || !_validExt(file, toolId)) {
    const { src } = _parseToolId(toolId);
    pushNotification({
      type: 'warning',
      message: `Invalid File Format. Please select a valid ${src.toUpperCase()} audio file.`,
    });
    return;
  }

  const tool  = getActiveTool();
  const color = tool ? (tool.color || '#FB923C') : '#FB923C';
  const zone  = document.getElementById('drop-zone');

  _audioToolId = toolId;
  removeAudioPanel();
  showScanProgress(zone, color);

  // Brief yield so the loading progress ring paints cleanly before thumbnail swap
  await new Promise((r) => setTimeout(r, 120));
  resetZoneContent(zone);

  _audioFile     = file;
  _audioBaseName = file.name.replace(/\.[^.]+$/, '');
  _audioToolId   = toolId;

  _showThumb(zone, file, color);
  _showSettingsPanel(file.size, color);
}

async function _submitConvert(file, outputFilename) {
  const tool = getActiveTool();
  if (!tool) return;

  const zone  = document.getElementById('drop-zone');
  const color = tool.color || '#FB923C';
  const { dst } = _parseToolId(_audioToolId);

  const panel = document.getElementById('audio-settings-panel');
  if (panel) panel.remove();
  const thumb = zone ? zone.querySelector('.dz-ebook-thumb-wrap') : null;
  if (thumb) thumb.remove();
  if (zone) zone.classList.remove('dz-has-ebook-thumb');

  const fd = new FormData();
  fd.append('file', file);
  fd.append('target_format', dst);
  fd.append('output_filename', outputFilename);

  showProgress(zone, 10, color, 'Converting…', tool.id);

  const earlyFilename = `${_audioBaseName || outputFilename}.${dst}`;
  const clientJobKey = setBgJob({ jobId: null, tool, filename: earlyFilename, progress: 5, state: 'submitting', sse: null });

  let jobId;
  try {
    const res  = await fetch(`${BACKEND}/api/audio/convert`, { method: 'POST', body: fd });
    const json = await res.json();
    if (!res.ok) {
      const detail = json.detail;
      const msg = Array.isArray(detail)
        ? detail.map((d) => d.msg || JSON.stringify(d)).join('; ')
        : (typeof detail === 'string' ? detail : JSON.stringify(detail));
      throw new Error(msg || `Server error ${res.status}`);
    }
    jobId = json.job_id;
  } catch (err) {
    showError(zone, `Upload failed: ${err.message}`, tool.id);
    clearBgJob(clientJobKey);
    return;
  }

  const sse   = new EventSource(`${BACKEND}/api/progress/${jobId}`);
  let lastPct = 0;

  setBgJob({ jobId, tool, filename: earlyFilename, progress: 10, state: 'running', sse });

  sse.onmessage = (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    const { state, progress, error } = data;
    const rawPct = typeof progress === 'number' ? progress : lastPct;
    const pct    = Math.max(lastPct, rawPct);
    lastPct      = pct;

    const bg = getBgJob(jobId);
    if (bg && bg.jobId === jobId) {
      bg.progress = Math.max(10, Math.min(100, pct));
      bg.state    = state === 'done' ? 'done' : (state === 'error' ? 'error' : 'running');
      if (data.filename) bg.filename = data.filename;
      syncBgJobBar();
    }

    if (state === 'running' || state === 'pending') {
      updateProgress(zone, Math.max(10, Math.min(98, pct)), color, tool.id);
      return;
    }

    sse.close();

    if (state === 'done') {
      updateProgress(zone, 100, color, tool.id);
      removeAudioPanel();
      const dlName = data.filename || earlyFilename;
      const onReset = () => {
        removeAudioPanel();
        const activeTool = getActiveTool();
        if (activeTool) {
          import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
            if (_updateDropZoneForTool) _updateDropZoneForTool(activeTool);
          }).catch(() => {});
        }
      };
      setTimeout(() => showDownload(zone, dlName, jobId, color, onReset, tool.id), 200);
      if (getActiveTool()?.id === tool.id) {
        document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (state === 'error') {
      showError(zone, error || 'Conversion failed. Please try again.', tool.id);
    }
  };

  sse.onerror = () => {
    sse.close();
    showError(zone, 'Lost connection to backend. Is the server running?', tool.id);
  };
}
