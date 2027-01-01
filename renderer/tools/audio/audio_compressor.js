/**
 * Audio Compressor
 *
 * Keeps the original audio container and uses the backend FFmpeg engine for
 * format-aware 30%, 50%, and 80% reduction presets.
 */

import { getActiveTool, setBgJob, getBgJob, syncBgJobBar, clearBgJob } from '../../scripts/toolstate.js';
import { pushNotification } from '../../scripts/notificationStore.js';
import { buildAudioThumbSvg } from '../../scripts/audio.js';
import {
  showScanProgress,
  showProgress,
  updateProgress,
  resetZoneContent,
  showDownload,
  showError,
} from '../shared/progress.js';

const BACKEND = 'http://127.0.0.1:8765';
const FORMAT_EXTS = new Set(['mp3', 'wav', 'vwav', 'flac', 'aac', 'ogg', 'm4a', 'opus', 'wma']);

let _audioFile = null;
let _audioBaseName = '';
let _audioFormat = '';

function _esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _fmt(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function _sourceFormat(file) {
  const ext = (file?.name || '').toLowerCase().split('.').pop() || '';
  return ext === 'vwav' ? 'wav' : ext;
}

function _validFile(file) {
  const ext = (file?.name || '').toLowerCase().split('.').pop() || '';
  return FORMAT_EXTS.has(ext);
}

export function removeAudioCompressorPanel() {
  document.getElementById('audio-compress-settings-panel')?.remove();
  const zone = document.getElementById('drop-zone');
  if (zone) {
    zone.querySelector('.dz-audio-compress-thumb-wrap')?.remove();
    zone.classList.remove('dz-has-audio-compress-thumb');
  }
  _audioFile = null;
  _audioBaseName = '';
  _audioFormat = '';
}

function _showThumb(zone, file, color) {
  zone.querySelector('.dz-audio-compress-thumb-wrap')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'dz-audio-compress-thumb-wrap';
  wrap.style.setProperty('--ac-color', color);
  wrap.innerHTML = `
    <div class="dz-audio-compress-thumb-card">
      <div class="dz-audio-compress-thumb-frame" style="border:2px solid ${color};background:#091815;box-shadow:0 4px 18px rgba(0,0,0,0.45)">
        ${buildAudioThumbSvg(_audioFormat, color, 'dz-audio-compress-thumb-icon')}
      </div>
      <button class="dz-audio-compress-thumb-remove" type="button" title="Remove file" aria-label="Remove file">&#x2715;</button>
    </div>
    <span class="dz-audio-compress-thumb-name">${_esc(file.name)}</span>
    <span class="dz-audio-compress-thumb-size">${_fmt(file.size)}</span>`;
  zone.classList.add('dz-has-audio-compress-thumb');
  zone.appendChild(wrap);

  wrap.querySelector('.dz-audio-compress-thumb-remove').addEventListener('click', (event) => {
    event.stopPropagation();
    removeAudioCompressorPanel();
    resetZoneContent(zone);
    import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
      const tool = getActiveTool();
      if (tool && _updateDropZoneForTool) _updateDropZoneForTool(tool);
    }).catch(() => {});
  });
}

function _showSettingsPanel(fileSize, color) {
  document.getElementById('audio-compress-settings-panel')?.remove();
  const heroCard = document.querySelector('.hero-card');
  if (!heroCard) return;

  const panel = document.createElement('div');
  panel.id = 'audio-compress-settings-panel';
  panel.className = 'cmp-panel audio-cmp-panel';
  panel.style.setProperty('--cmp-color', color);
  panel.innerHTML = `
    <div class="cmp-header">
      <span class="cmp-header-badge">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2 9h2l1.5-5L8 13l1.8-7L11 9h3" stroke="${color}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span class="cmp-header-text">Original Size: <strong>${_fmt(fileSize)}</strong></span>
      </span>
      <button class="cmp-change-btn" id="audio-cmp-change-btn" type="button" title="Pick a different file">Change file</button>
    </div>

    <div class="cmp-section">
      <div class="cmp-section-title">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2 6h8M6 2v8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
        Target Size Reduction
      </div>
      <div class="cmp-reduction-group" id="audio-cmp-reduction-group">
        <button class="cmp-reduction-btn" type="button" data-reduction="30"><span class="cmp-reduction-title">30% <span class="cmp-reduction-sub">Low</span></span><span class="cmp-reduction-size">~${_fmt(fileSize * 0.7)}</span></button>
        <button class="cmp-reduction-btn cmp-reduction-btn--active" type="button" data-reduction="50"><span class="cmp-reduction-title">50% <span class="cmp-reduction-sub">Medium</span></span><span class="cmp-reduction-size">~${_fmt(fileSize * 0.5)}</span></button>
        <button class="cmp-reduction-btn" type="button" data-reduction="80"><span class="cmp-reduction-title">80% <span class="cmp-reduction-sub">High</span></span><span class="cmp-reduction-size">~${_fmt(fileSize * 0.2)}</span></button>
      </div>
    </div>

    <div class="cmp-actions">
      <input class="cmp-filename-input" id="audio-cmp-filename-input" type="text" placeholder="Output filename (optional)" maxlength="120" spellcheck="false"/>
      <span class="cmp-filename-ext">.${_audioFormat}</span>
      <button class="cmp-submit-btn" id="audio-cmp-submit-btn" type="button">Compress Audio</button>
    </div>`;

  heroCard.appendChild(panel);
  requestAnimationFrame(() => panel.classList.add('cmp-panel--visible'));

  const buttons = panel.querySelectorAll('[data-reduction]');
  buttons.forEach((button) => button.addEventListener('click', () => {
    buttons.forEach((item) => item.classList.remove('cmp-reduction-btn--active'));
    button.classList.add('cmp-reduction-btn--active');
  }));

  panel.querySelector('#audio-cmp-change-btn').addEventListener('click', () => {
    const tool = getActiveTool();
    removeAudioCompressorPanel();
    const zone = document.getElementById('drop-zone');
    resetZoneContent(zone);
    if (tool) import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
      if (_updateDropZoneForTool) _updateDropZoneForTool(tool);
    }).catch(() => {});
  });

  panel.querySelector('#audio-cmp-submit-btn').addEventListener('click', () => {
    if (!_audioFile) return;
    const level = Number(panel.querySelector('[data-reduction].cmp-reduction-btn--active')?.dataset.reduction || 50);
    const filename = panel.querySelector('#audio-cmp-filename-input')?.value.trim() || `${_audioBaseName}_compressed`;
    document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    _submitCompress(_audioFile, level, filename);
  });

  const filename = panel.querySelector('#audio-cmp-filename-input');
  if (filename) filename.value = `${_audioBaseName}_compressed`;
}

export async function handleAudioCompressorFilePicked(file) {
  if (!file || !_validFile(file)) {
    pushNotification({
      type: 'warning',
      message: 'Invalid File Format. Please select MP3, WAV, FLAC, AAC, OGG, M4A, OPUS, or WMA audio.',
    });
    return;
  }

  const tool = getActiveTool();
  const color = tool?.color || '#FBBF24';
  const zone = document.getElementById('drop-zone');
  removeAudioCompressorPanel();
  showScanProgress(zone, color);
  await new Promise((resolve) => setTimeout(resolve, 120));
  resetZoneContent(zone);

  _audioFile = file;
  _audioBaseName = file.name.replace(/\.[^.]+$/, '');
  _audioFormat = _sourceFormat(file);
  _showThumb(zone, file, color);
  _showSettingsPanel(file.size, color);
}

async function _submitCompress(file, compressionLevel, outputFilename) {
  const tool = getActiveTool();
  if (!tool) return;
  const zone = document.getElementById('drop-zone');
  const color = tool.color || '#FBBF24';
  const outputFormat = _audioFormat;
  const earlyFilename = `${_audioBaseName || outputFilename}.${outputFormat}`;

  document.getElementById('audio-compress-settings-panel')?.remove();
  zone?.querySelector('.dz-audio-compress-thumb-wrap')?.remove();
  zone?.classList.remove('dz-has-audio-compress-thumb');

  const fd = new FormData();
  fd.append('file', file);
  fd.append('compression_level', String(compressionLevel));
  fd.append('output_filename', outputFilename);
  showProgress(zone, 10, color, 'Compressing…', tool.id);

  const clientJobKey = setBgJob({ jobId: null, tool, filename: earlyFilename, progress: 5, state: 'submitting', sse: null });
  let jobId;
  try {
    const response = await fetch(`${BACKEND}/api/audio/compress`, { method: 'POST', body: fd });
    const json = await response.json();
    if (!response.ok) throw new Error(typeof json.detail === 'string' ? json.detail : `Server error ${response.status}`);
    jobId = json.job_id;
  } catch (error) {
    showError(zone, `Upload failed: ${error.message}`, tool.id);
    clearBgJob(clientJobKey);
    return;
  }

  const sse = new EventSource(`${BACKEND}/api/progress/${jobId}`);
  let lastPct = 0;
  setBgJob({ jobId, tool, filename: earlyFilename, progress: 10, state: 'running', sse });
  sse.onmessage = (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    const { state, progress, error } = data;
    const pct = Math.max(lastPct, typeof progress === 'number' ? progress : lastPct);
    lastPct = pct;
    const bg = getBgJob(jobId);
    if (bg && bg.jobId === jobId) {
      bg.progress = Math.max(10, Math.min(100, pct));
      bg.state = state === 'done' ? 'done' : (state === 'error' ? 'error' : 'running');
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
      removeAudioCompressorPanel();
      const onReset = () => {
        removeAudioCompressorPanel();
        const activeTool = getActiveTool();
        if (activeTool) import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
          if (_updateDropZoneForTool) _updateDropZoneForTool(activeTool);
        }).catch(() => {});
      };
      setTimeout(() => showDownload(zone, data.filename || earlyFilename, jobId, color, onReset, tool.id), 200);
      return;
    }
    if (state === 'error') showError(zone, error || 'Compression failed. Please try again.', tool.id);
  };
  sse.onerror = () => {
    sse.close();
    showError(zone, 'Lost connection to backend. Is the server running?', tool.id);
  };
}

