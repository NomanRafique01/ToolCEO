/**
 * tools/audio/audio_trimmer.js
 *
 * Interactive CapCut-style Audio Trimmer for ToolCEO.
 * Uses shared waveform timeline & transport controls from waveform_shared.js.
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
import {
  escHtml,
  fmtBytes,
  fmtTime,
  decodeAudioWithFallback,
  buildWaveformStageHTML,
  buildTransportControlsHTML,
  createWaveformController,
} from './waveform_shared.js';

const BACKEND = 'http://127.0.0.1:8765';
const SUPPORTED_EXTS = ['.mp3', '.wav', '.vwav', '.flac', '.aac', '.ogg', '.m4a', '.opus', '.wma'];
const MIN_TRIM_GAP = 0.2;
const PART_COLORS = ['#38BDF8', '#34D399', '#A78BFA', '#FBBF24', '#F472B6', '#2DD4BF', '#84CC16'];

let _trimFile     = null;
let _trimBaseName = '';
let _trimExt      = 'mp3';
let _trimMode     = 'single'; // 'single' | 'parts'
let _parts        = [];       // [{ id, name, start, end, color }]
let _activePartId = null;
let _partSeq      = 1;
let _audioCtx     = null;
let _audioBuffer  = null;
let _peaks        = [];
let _duration     = 0;
let _waveCtrl     = null;

function _validAudioFile(file) {
  const name = (file?.name || '').toLowerCase();
  return SUPPORTED_EXTS.some((ext) => name.endsWith(ext));
}

function _restoreExploreCards() {
  const explore = document.getElementById('explore-section');
  if (explore) explore.classList.remove('is-trimmer-active');
}

export function removeAudioTrimmerPanel() {
  if (_waveCtrl) {
    _waveCtrl.destroy();
    _waveCtrl = null;
  }
  if (_audioCtx && _audioCtx.state !== 'closed') {
    _audioCtx.close().catch(() => {});
  }
  _audioCtx     = null;
  _audioBuffer  = null;
  _peaks        = [];
  _duration     = 0;
  _trimFile     = null;
  _parts        = [];
  _activePartId = null;
  _partSeq      = 1;
  _trimMode     = 'single';

  const panel = document.getElementById('audio-trimmer-panel');
  if (panel) panel.remove();

  _restoreExploreCards();

  const zone = document.getElementById('drop-zone');
  if (zone) {
    const thumb = zone.querySelector('.dz-ebook-thumb-wrap');
    if (thumb) thumb.remove();
    zone.classList.remove('dz-has-ebook-thumb');
  }
}

function _showThumb(zone, file, color) {
  const old = zone.querySelector('.dz-ebook-thumb-wrap');
  if (old) old.remove();

  const wrap = document.createElement('div');
  wrap.className = 'dz-ebook-thumb-wrap';
  wrap.style.setProperty('--eb-color', color);
  wrap.innerHTML = `
    <div class="dz-ebook-thumb-card">
      <div class="dz-ebook-thumb-frame" style="border:2px solid ${color};background:#091815;box-shadow:0 4px 18px rgba(0,0,0,0.45)">
        ${buildAudioThumbSvg(_trimExt, color, 'dz-ebook-thumb-icon')}
      </div>
      <button class="dz-ebook-thumb-remove" title="Remove file" aria-label="Remove file">&#x2715;</button>
    </div>
    <span class="dz-ebook-thumb-name">${escHtml(file.name)}</span>
    <span class="dz-ebook-thumb-size">${fmtBytes(file.size)}</span>`;

  zone.classList.add('dz-has-ebook-thumb');
  zone.appendChild(wrap);

  wrap.querySelector('.dz-ebook-thumb-remove').addEventListener('click', (e) => {
    e.stopPropagation();
    removeAudioTrimmerPanel();
    resetZoneContent(zone);
    import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
      const t = getActiveTool();
      if (t && _updateDropZoneForTool) _updateDropZoneForTool(t);
    }).catch(() => {});
  });
}

function _getActivePart() {
  if (_trimMode !== 'parts') return null;
  return _parts.find((p) => p.id === _activePartId) || _parts[0] || null;
}

function _addFullPart() {
  const idx = _partSeq++;
  const part = {
    id: idx,
    name: `Part ${idx}`,
    start: 0,
    end: _duration,
    color: PART_COLORS[(idx - 1) % PART_COLORS.length],
  };
  _parts.push(part);
  _activePartId = part.id;
  if (_waveCtrl) _waveCtrl.setRange(part.start, part.end, 0);
  return part;
}

function _syncPartsBands(panel) {
  const bandsEl = panel.querySelector('#trim-parts-bands');
  if (!bandsEl) return;
  if (_trimMode !== 'parts' || !_parts.length || _duration <= 0) {
    bandsEl.innerHTML = '';
    return;
  }

  const existingIds = new Set(Array.from(bandsEl.children).map((el) => Number(el.dataset.partId)));
  const currentIds  = new Set(_parts.map((p) => p.id));
  const needsRebuild = existingIds.size !== currentIds.size || _parts.some((p) => !existingIds.has(p.id));

  if (needsRebuild) {
    bandsEl.innerHTML = _parts.map((p) => `
      <div class="trim-part-layer${p.id === _activePartId ? ' is-active' : ''}" data-part-id="${p.id}" style="--part-color:${p.color}">
        <div class="trim-part-band">
          <span class="trim-part-band-tag">${escHtml(p.name)}</span>
        </div>
        <div class="trim-part-handle trim-part-handle--left" data-part-id="${p.id}" data-handle="left" title="${escHtml(p.name)} Start">
          <span class="trim-handle-grip"></span>
          <span class="trim-handle-tip"></span>
        </div>
        <div class="trim-part-handle trim-part-handle--right" data-part-id="${p.id}" data-handle="right" title="${escHtml(p.name)} End">
          <span class="trim-handle-grip"></span>
          <span class="trim-handle-tip"></span>
        </div>
      </div>`).join('');
  }

  _parts.forEach((p) => {
    const layer = bandsEl.querySelector(`.trim-part-layer[data-part-id="${p.id}"]`);
    if (!layer) return;
    layer.classList.toggle('is-active', p.id === _activePartId);

    const leftPct  = (p.start / _duration) * 100;
    const rightPct = (p.end / _duration) * 100;
    const band     = layer.querySelector('.trim-part-band');
    const hL       = layer.querySelector('.trim-part-handle--left');
    const hR       = layer.querySelector('.trim-part-handle--right');

    if (band) {
      band.style.left  = `${leftPct}%`;
      band.style.width = `${Math.max(0, rightPct - leftPct)}%`;
    }
    if (hL) {
      hL.style.left = `${leftPct}%`;
      const tip = hL.querySelector('.trim-handle-tip');
      if (tip) tip.textContent = fmtTime(p.start);
    }
    if (hR) {
      hR.style.left = `${rightPct}%`;
      const tip = hR.querySelector('.trim-handle-tip');
      if (tip) tip.textContent = fmtTime(p.end);
    }
  });
}

function _syncPartsListTimes(panel) {
  if (_trimMode !== 'parts') return;
  _parts.forEach((p) => {
    const row = panel.querySelector(`.trim-part-item[data-part-id="${p.id}"]`);
    if (!row) return;
    row.classList.toggle('is-active', p.id === _activePartId);
    const rangeEl = row.querySelector('.trim-part-range');
    if (rangeEl) {
      rangeEl.innerHTML = `${fmtTime(p.start)} &rarr; ${fmtTime(p.end)} (${fmtTime(p.end - p.start)})`;
    }
  });
}

function _syncPartButtons(panel, { isPlaying, playingPartId, pausedPartId }) {
  panel.querySelectorAll('.trim-part-item').forEach((row) => {
    const pid = Number(row.dataset.partId);
    const btn = row.querySelector('[data-act="play"]');
    if (!btn) return;
    const isThisPlaying = isPlaying && playingPartId === pid;
    const isThisPaused  = !isPlaying && pausedPartId === pid;
    btn.classList.toggle('is-playing', isThisPlaying);
    btn.classList.toggle('is-paused', isThisPaused);
    if (isThisPlaying) {
      btn.textContent = 'Pause';
      btn.title = 'Pause part';
    } else if (isThisPaused) {
      btn.textContent = 'Resume';
      btn.title = 'Resume part';
    } else {
      btn.textContent = 'Play';
      btn.title = 'Preview part';
    }
  });
}

function _renderPartsList(panel) {
  const section = panel.querySelector('#trim-parts-section');
  const listEl  = panel.querySelector('#trim-parts-list');
  const countEl = panel.querySelector('#trim-parts-count');
  const addBtn  = panel.querySelector('#trim-add-part-btn');
  const extEl   = panel.querySelector('#trim-output-ext');
  const subBtn  = panel.querySelector('#trim-submit-btn');
  const nameIn  = panel.querySelector('#trim-filename-input');

  const isParts = _trimMode === 'parts';
  if (section) section.style.display = isParts ? '' : 'none';
  if (addBtn)  addBtn.style.display  = isParts ? '' : 'none';
  if (extEl)   extEl.textContent     = isParts ? '.zip' : `.${_trimExt}`;
  if (subBtn)  subBtn.textContent    = isParts ? 'Export ZIP' : 'Trim Audio';
  if (nameIn) {
    const cur = nameIn.value.trim();
    if (isParts && (!cur || cur === `${_trimBaseName}_trimmed`)) {
      nameIn.value = `${_trimBaseName}_parts`;
    } else if (!isParts && (!cur || cur === `${_trimBaseName}_parts`)) {
      nameIn.value = `${_trimBaseName}_trimmed`;
    }
  }

  if (_waveCtrl) _waveCtrl.syncUI();
  if (!isParts || !listEl) return;

  if (countEl) countEl.textContent = `${_parts.length}`;

  if (!_parts.length) {
    listEl.innerHTML = `<div class="trim-parts-hint">Add a part to cut multiple sections into one archive.</div>`;
    return;
  }

  listEl.innerHTML = _parts.map((p) => `
    <div class="trim-part-item${p.id === _activePartId ? ' is-active' : ''}" data-part-id="${p.id}" style="--part-color:${p.color}">
      <div class="trim-part-info">
        <span class="trim-part-name">
          <span class="trim-part-dot" style="background:${p.color}"></span>
          ${escHtml(p.name)}
        </span>
        <span class="trim-part-range">${fmtTime(p.start)} &rarr; ${fmtTime(p.end)} (${fmtTime(p.end - p.start)})</span>
      </div>
      <div class="trim-part-actions">
        <button type="button" class="trim-part-btn" data-act="play" title="Preview part">Play</button>
        <button type="button" class="trim-part-btn" data-act="load" title="Select part">Select</button>
        <button type="button" class="trim-part-btn trim-part-btn--del" data-act="del" title="Remove part">&times;</button>
      </div>
    </div>`).join('');

  listEl.querySelectorAll('.trim-part-item').forEach((row) => {
    const part = _parts.find((p) => p.id === Number(row.dataset.partId));
    if (!part) return;
    row.querySelector('[data-act="load"]').addEventListener('click', () => {
      _activePartId = part.id;
      if (_waveCtrl) _waveCtrl.setRange(part.start, part.end, part.start);
    });
    row.querySelector('[data-act="play"]').addEventListener('click', () => {
      if (!_waveCtrl) return;
      const st = _waveCtrl.getRange();
      const { pausedPartId, pausedPartPos } = _waveCtrl.getPausedPart();

      if (st.isPlaying) {
        _waveCtrl.stopPlayback({ keepPausedPart: true });
        _waveCtrl.setPausedPart(part.id, st.playheadSec);
        return;
      }
      if (!st.isPlaying && pausedPartId === part.id) {
        _activePartId = part.id;
        const resumePos = Math.max(part.start, Math.min(part.end - 0.05, pausedPartPos));
        _waveCtrl.setRange(part.start, part.end, resumePos);
        _waveCtrl.startPlayback(part.id);
        return;
      }
      _waveCtrl.stopPlayback();
      _activePartId = part.id;
      _waveCtrl.setRange(part.start, part.end, part.start);
      _waveCtrl.startPlayback(part.id);
    });
    row.querySelector('[data-act="del"]').addEventListener('click', () => {
      if (_waveCtrl) _waveCtrl.stopPlayback();
      _parts = _parts.filter((p) => p.id !== part.id);
      if (!_parts.length) {
        _partSeq      = 1;
        _activePartId = null;
        _trimMode     = 'single';
        if (_waveCtrl) _waveCtrl.setRange(0, _duration, 0);
        panel.querySelectorAll('.trim-mode-btn').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.mode === 'single');
        });
        _renderPartsList(panel);
        return;
      }
      if (_activePartId === part.id) {
        _activePartId = _parts[_parts.length - 1].id;
      }
      _renderPartsList(panel);
    });
  });
}

function _showTrimmerPanel(file, color) {
  const existing = document.getElementById('audio-trimmer-panel');
  if (existing) existing.remove();

  const explore = document.getElementById('explore-section');
  const host = explore || document.querySelector('.hero-card');
  if (!host) return;

  if (explore) {
    explore.classList.add('is-trimmer-active');
  }

  const panel = document.createElement('div');
  panel.id        = 'audio-trimmer-panel';
  panel.className = 'trim-panel';
  panel.style.setProperty('--eb-color', color);

  panel.innerHTML = `
    <div class="eb-header">
      <span class="eb-header-badge">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <line x1="6" y1="4" x2="6" y2="10"/><circle cx="6" cy="12" r="2"/><line x1="6" y1="14" x2="6" y2="20"/>
          <line x1="12" y1="4" x2="12" y2="6"/><circle cx="12" cy="8" r="2"/><line x1="12" y1="10" x2="12" y2="20"/>
          <line x1="18" y1="4" x2="18" y2="14"/><circle cx="18" cy="16" r="2"/><line x1="18" y1="18" x2="18" y2="20"/>
        </svg>
        <span class="eb-header-text">
          <strong>${_trimExt.toUpperCase()}</strong> &middot; ${fmtTime(_duration)} &middot; ${fmtBytes(file.size)}
        </span>
      </span>
      <div class="trim-header-right">
        <div class="trim-mode-switch" role="tablist" aria-label="Trim mode">
          <button type="button" class="trim-mode-btn is-active" data-mode="single">Single Cut</button>
          <button type="button" class="trim-mode-btn" data-mode="parts">Parts (ZIP)</button>
        </div>
        <button class="eb-change-btn" id="trim-change-btn" title="Pick a different file">Change file</button>
      </div>
    </div>

    ${buildWaveformStageHTML(0, _duration, { showPartsBands: true, showPlayheadTime: true })}
    ${buildTransportControlsHTML(0, _duration, { showAddPart: true })}

    <div class="trim-parts-section" id="trim-parts-section" style="display:none">
      <div class="trim-parts-head">
        <span>Parts (<span id="trim-parts-count">0</span>)</span>
        <span class="trim-parts-hint">Exported as a .zip archive</span>
      </div>
      <div class="trim-parts-list" id="trim-parts-list"></div>
    </div>

    <div class="eb-actions" style="margin-top:12px;">
      <input class="eb-filename-input" id="trim-filename-input"
             type="text" placeholder="Output filename"
             maxlength="120" spellcheck="false"/>
      <span class="eb-filename-ext" id="trim-output-ext">.${_trimExt}</span>
      <button class="eb-submit-btn" id="trim-submit-btn">Trim Audio</button>
    </div>`;

  host.appendChild(panel);

  _waveCtrl = createWaveformController({
    panel,
    color,
    duration: _duration,
    peaks: _peaks,
    audioCtx: _audioCtx,
    audioBuffer: _audioBuffer,
    minGap: MIN_TRIM_GAP,
    isPartsMode: () => _trimMode === 'parts',
    getActivePart: _getActivePart,
    getParts: () => _parts,
    setActivePartId: (id) => { _activePartId = id; },
    onSyncUI: () => {
      _syncPartsBands(panel);
      _syncPartsListTimes(panel);
    },
    onPlaybackButtonsSync: (state) => _syncPartButtons(panel, state),
    onUnavailablePreview: () => {
      pushNotification({
        type: 'info',
        message: 'Audio preview is unavailable for this codec. Export still works.',
      });
    },
  });

  requestAnimationFrame(() => {
    panel.classList.add('eb-panel--visible');
    _waveCtrl.syncUI();
    setTimeout(() => {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  });

  const filenameInput = panel.querySelector('#trim-filename-input');
  if (filenameInput && _trimBaseName) {
    filenameInput.value = `${_trimBaseName}_trimmed`;
  }

  panel.querySelector('#trim-change-btn').addEventListener('click', () => {
    const tool = getActiveTool();
    removeAudioTrimmerPanel();
    const zone = document.getElementById('drop-zone');
    resetZoneContent(zone);
    if (tool) {
      import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
        if (_updateDropZoneForTool) _updateDropZoneForTool(tool);
      }).catch(() => {});
    }
  });

  panel.querySelectorAll('.trim-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      _trimMode = btn.dataset.mode;
      panel.querySelectorAll('.trim-mode-btn').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.mode === _trimMode);
      });
      if (_trimMode === 'parts' && !_parts.length) {
        _addFullPart();
      }
      _renderPartsList(panel);
    });
  });

  panel.querySelector('#trim-add-part-btn').addEventListener('click', () => {
    _addFullPart();
    _renderPartsList(panel);
  });

  panel.querySelector('#trim-submit-btn').addEventListener('click', () => {
    if (!_trimFile) return;
    if (_trimMode === 'parts') {
      if (!_parts.length) {
        pushNotification({ type: 'warning', message: 'Add at least one part before exporting.' });
        return;
      }
      if (_waveCtrl) _waveCtrl.stopPlayback();
      const outName = (filenameInput ? filenameInput.value.trim() : '') || `${_trimBaseName}_parts`;
      const partsCopy = _parts.map((p) => ({ name: p.name, start: p.start, end: p.end }));
      document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
      _submitTrimParts(_trimFile, partsCopy, outName);
      return;
    }
    if (_waveCtrl) _waveCtrl.stopPlayback();
    const { startSec, endSec } = _waveCtrl.getRange();
    const outName = (filenameInput ? filenameInput.value.trim() : '') || `${_trimBaseName}_trimmed`;
    document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    _submitTrim(_trimFile, startSec, endSec, outName);
  });
}

export async function handleAudioTrimmerFilePicked(file) {
  if (!file || !_validAudioFile(file)) {
    pushNotification({
      type: 'warning',
      message: 'Unsupported format. Select MP3, WAV/VWAV, FLAC, AAC, OGG, M4A, OPUS, or WMA.',
    });
    return;
  }

  const tool  = getActiveTool();
  const color = tool ? (tool.color || '#F87171') : '#F87171';
  const zone  = document.getElementById('drop-zone');

  removeAudioTrimmerPanel();
  showScanProgress(zone, color);

  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (_audioCtx && _audioCtx.state !== 'closed') {
      await _audioCtx.close().catch(() => {});
    }
    _audioCtx = new Ctx();
    const decoded = await decodeAudioWithFallback(file, _audioCtx, { numPeaks: 360 });
    _audioBuffer = decoded.audioBuffer;
    _duration    = decoded.duration;
    _peaks       = decoded.peaks;
  } catch (err) {
    resetZoneContent(zone);
    pushNotification({ type: 'error', message: `Could not load audio: ${err.message}` });
    return;
  }

  resetZoneContent(zone);
  _trimFile     = file;
  _trimBaseName = file.name.replace(/\.[^.]+$/, '');
  _trimExt      = (file.name.split('.').pop() || 'mp3').toLowerCase();

  _showThumb(zone, file, color);
  _showTrimmerPanel(file, color);
}

async function _submitTrim(file, startTime, endTime, outputFilename) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('start_time', startTime.toFixed(3));
  fd.append('end_time', endTime.toFixed(3));
  fd.append('output_filename', outputFilename);

  const ext = _trimExt || 'mp3';
  await _runTrimJob(`${BACKEND}/api/audio/trim`, fd, `${outputFilename}.${ext}`, 'Trimming audio…');
}

async function _submitTrimParts(file, parts, outputFilename) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('parts_json', JSON.stringify(parts));
  fd.append('output_filename', outputFilename);

  await _runTrimJob(`${BACKEND}/api/audio/trim-parts`, fd, `${outputFilename}.zip`, `Exporting ${parts.length} parts…`);
}

async function _runTrimJob(endpoint, fd, earlyFilename, statusText) {
  const tool = getActiveTool();
  if (!tool) return;

  const zone  = document.getElementById('drop-zone');
  const color = tool.color || '#F87171';

  removeAudioTrimmerPanel();
  showProgress(zone, 10, color, statusText, tool.id);

  const clientJobKey = setBgJob({ jobId: null, tool, filename: earlyFilename, progress: 5, state: 'submitting', sse: null });

  let jobId;
  try {
    const res  = await fetch(endpoint, { method: 'POST', body: fd });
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
      const dlName = data.filename || earlyFilename;
      const onReset = () => {
        removeAudioTrimmerPanel();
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
      showError(zone, error || 'Trim failed. Please try again.', tool.id);
    }
  };

  sse.onerror = () => {
    sse.close();
    showError(zone, 'Lost connection to backend. Is the server running?', tool.id);
  };
}
