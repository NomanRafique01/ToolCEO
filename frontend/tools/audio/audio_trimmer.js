/**
 * tools/audio/audio_trimmer.js
 *
 * Interactive CapCut-style Audio Trimmer for ToolCEO.
 * Accepts any supported audio format, renders an exact high-DPI waveform
 * banner with draggable Start/End handles, playhead scrubbing, live selection
 * preview ("Start"), precision timecode controls, and FFmpeg backend trimming.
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
const SUPPORTED_EXTS = ['.mp3', '.wav', '.vwav', '.flac', '.aac', '.ogg', '.m4a', '.opus', '.wma'];
const MIN_TRIM_GAP = 0.2;
const PART_COLORS = ['#38BDF8', '#34D399', '#A78BFA', '#FBBF24', '#F472B6', '#2DD4BF', '#84CC16'];

let _trimFile       = null;
let _trimBaseName   = '';
let _trimExt        = 'mp3';
let _trimMode       = 'single'; // 'single' | 'parts'
let _parts          = [];       // [{ id, name, start, end, color }]
let _activePartId   = null;
let _partSeq        = 1;
let _playingPartId  = null;
let _pausedPartId   = null;
let _pausedPartPos  = 0;
let _audioCtx       = null;
let _audioBuffer    = null;
let _peaks          = [];
let _duration       = 0;
let _startSec       = 0;
let _endSec         = 0;
let _playheadSec    = 0;
let _isPlaying      = false;
let _isLooping      = false;
let _sourceNode     = null;
let _playOriginCtx  = 0;
let _playOriginPos  = 0;
let _rafId          = 0;
let _resizeObserver = null;

function _esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _fmtBytes(bytes) {
  if (bytes < 1024)        return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function _fmtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem  = s - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10 + 1e-6);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

function _parseTime(str) {
  const clean = String(str || '').trim();
  if (!clean) return NaN;
  if (/^\d+(?:\.\d+)?$/.test(clean)) return parseFloat(clean);
  const m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(clean);
  if (!m) return NaN;
  return parseInt(m[1], 10) * 60 + parseFloat(m[2]);
}

function _validAudioFile(file) {
  const name = (file?.name || '').toLowerCase();
  return SUPPORTED_EXTS.some((ext) => name.endsWith(ext));
}

function _syncPlaybackButtons() {
  const playBtn = document.getElementById('trim-play-btn');
  if (playBtn) {
    playBtn.innerHTML = _isPlaying
      ? `${_pauseIconSvg()}<span>Pause</span>`
      : `${_playIconSvg()}<span>Start</span>`;
  }

  document.querySelectorAll('.trim-part-item').forEach((row) => {
    const pid = Number(row.dataset.partId);
    const btn = row.querySelector('[data-act="play"]');
    if (!btn) return;
    const isThisPlaying = _isPlaying && _playingPartId === pid;
    const isThisPaused  = !_isPlaying && _pausedPartId === pid;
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

function _stopPlayback({ keepPausedPart = false } = {}) {
  _isPlaying = false;
  if (_rafId) {
    cancelAnimationFrame(_rafId);
    _rafId = 0;
  }
  if (_sourceNode) {
    try { _sourceNode.onended = null; _sourceNode.stop(); } catch { /* ignore */ }
    _sourceNode = null;
  }
  _playingPartId = null;
  if (!keepPausedPart) {
    _pausedPartId  = null;
    _pausedPartPos = 0;
  }
  _syncPlaybackButtons();
}

function _playIconSvg() {
  return `<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M4 2.8v10.4a.6.6 0 0 0 .92.5l8.4-5.2a.6.6 0 0 0 0-1l-8.4-5.2A.6.6 0 0 0 4 2.8Z"/>
  </svg>`;
}

function _pauseIconSvg() {
  return `<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <rect x="3.5" y="2.8" width="3.2" height="10.4" rx="0.8"/>
    <rect x="9.3" y="2.8" width="3.2" height="10.4" rx="0.8"/>
  </svg>`;
}

function _restoreExploreCards() {
  const explore = document.getElementById('explore-section');
  if (explore) explore.classList.remove('is-trimmer-active');
}

export function removeAudioTrimmerPanel() {
  _stopPlayback();
  if (_resizeObserver) {
    _resizeObserver.disconnect();
    _resizeObserver = null;
  }
  if (_audioCtx && _audioCtx.state !== 'closed') {
    _audioCtx.close().catch(() => {});
  }
  _audioCtx    = null;
  _audioBuffer = null;
  _peaks       = [];
  _duration    = 0;
  _trimFile    = null;
  _parts       = [];
  _activePartId = null;
  _partSeq     = 1;
  _trimMode    = 'single';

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

function _computePeaksFromBuffer(audioBuffer, numPeaks = 320) {
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;
  const total = ch0.length;
  const step  = Math.max(1, Math.floor(total / numPeaks));
  const peaks = new Array(numPeaks);

  let maxVal = 0.001;
  for (let i = 0; i < numPeaks; i++) {
    const start = i * step;
    const end   = Math.min(total, start + step);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const s = ch1 ? (Math.abs(ch0[j]) + Math.abs(ch1[j])) * 0.5 : Math.abs(ch0[j]);
      if (s > peak) peak = s;
    }
    peaks[i] = peak;
    if (peak > maxVal) maxVal = peak;
  }
  for (let i = 0; i < numPeaks; i++) {
    peaks[i] = Math.max(0.04, Math.min(1, peaks[i] / maxVal));
  }
  return peaks;
}

async function _decodeAudioFile(file) {
  const buf = await file.arrayBuffer();
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (_audioCtx && _audioCtx.state !== 'closed') {
    await _audioCtx.close().catch(() => {});
  }
  _audioCtx = new Ctx();

  try {
    const decoded = await _audioCtx.decodeAudioData(buf);
    _audioBuffer = decoded;
    _duration    = decoded.duration;
    _peaks       = _computePeaksFromBuffer(decoded, 360);
    return;
  } catch {
    // Normalize codecs and WAV variants that Chromium's decoder rejects, then
    // decode the standard PCM WAV so the trimmer can still preview the source.
    try {
      const previewFd = new FormData();
      previewFd.append('file', file);
      const previewRes = await fetch(`${BACKEND}/api/audio/preview`, {
        method: 'POST',
        body: previewFd,
      });
      if (!previewRes.ok) throw new Error('Could not create audio preview');
      const normalizedBuf = await previewRes.arrayBuffer();
      const decoded = await _audioCtx.decodeAudioData(normalizedBuf);
      _audioBuffer = decoded;
      _duration    = decoded.duration;
      _peaks       = _computePeaksFromBuffer(decoded, 360);
      return;
    } catch {
      // Keep waveform extraction as a final fallback when preview decoding is
      // unavailable. Export/trim can still work without live playback.
    }

    // Fallback to backend FFmpeg peak extraction (e.g., WMA)
    const fd = new FormData();
    fd.append('file', file);
    fd.append('num_peaks', '360');
    const res = await fetch(`${BACKEND}/api/audio/peaks`, { method: 'POST', body: fd });
    if (!res.ok) throw new Error('Could not decode audio file');
    const data = await res.json();
    _audioBuffer = null;
    _duration    = Number(data.duration) || 0;
    _peaks       = Array.isArray(data.peaks) && data.peaks.length ? data.peaks : new Array(360).fill(0.15);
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
    <span class="dz-ebook-thumb-name">${_esc(file.name)}</span>
    <span class="dz-ebook-thumb-size">${_fmtBytes(file.size)}</span>`;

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

function _drawWaveform(canvas, color) {
  if (!canvas || !_peaks.length) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w   = Math.round(rect.width * dpr);
  const h   = Math.round(rect.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width  = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Subtle center reference line
  const midY = h / 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth   = Math.max(1, dpr);
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(w, midY);
  ctx.stroke();

  const barStep = w / _peaks.length;
  const barW    = Math.max(1.5 * dpr, barStep * 0.62);
  const maxAmp  = h * 0.42;
  const startRatio = _duration > 0 ? _startSec / _duration : 0;
  const endRatio   = _duration > 0 ? _endSec / _duration : 1;

  for (let i = 0; i < _peaks.length; i++) {
    const ratio = i / _peaks.length;
    const inSel = ratio >= startRatio && ratio <= endRatio;
    const barH  = Math.max(3 * dpr, _peaks[i] * maxAmp);
    const x     = i * barStep + (barStep - barW) * 0.5;

    ctx.fillStyle = inSel ? color : 'rgba(148, 163, 184, 0.34)';
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, midY - barH, barW, barH * 2, barW * 0.5);
    } else {
      ctx.rect(x, midY - barH, barW, barH * 2);
    }
    ctx.fill();
  }
}

function _buildRuler(rulerEl) {
  if (!rulerEl || _duration <= 0) return;
  const tickCount = 6;
  let html = '';
  for (let i = 0; i <= tickCount; i++) {
    const ratio = i / tickCount;
    const pct   = ratio * 100;
    const label = _fmtTime(ratio * _duration);
    const style = i === tickCount
      ? `right:0;border-left:none;border-right:1px solid rgba(255,255,255,0.12);padding-right:4px;`
      : `left:${pct.toFixed(2)}%;`;
    html += `<span class="trim-ruler-tick" style="${style}">${label}</span>`;
  }
  rulerEl.innerHTML = html;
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
  _startSec     = part.start;
  _endSec       = part.end;
  _playheadSec  = 0;
  return part;
}

function _syncTrimUI(panel, color) {
  const activePart = _getActivePart();
  if (activePart) {
    _startSec = activePart.start;
    _endSec   = activePart.end;
  }

  const isParts  = _trimMode === 'parts';
  const startPct = _duration > 0 ? (_startSec / _duration) * 100 : 0;
  const endPct   = _duration > 0 ? (_endSec / _duration) * 100 : 100;
  const playPct  = _duration > 0 ? (_playheadSec / _duration) * 100 : 0;

  const maskL   = panel.querySelector('.trim-mask--left');
  const maskR   = panel.querySelector('.trim-mask--right');
  const selEl   = panel.querySelector('.trim-selection');
  const handleL = panel.querySelector('.trim-handle--left');
  const handleR = panel.querySelector('.trim-handle--right');
  const playEl  = panel.querySelector('.trim-playhead');

  [maskL, maskR, selEl, handleL, handleR].forEach((el) => {
    if (el) el.style.display = isParts ? 'none' : '';
  });

  if (!isParts) {
    if (maskL)   maskL.style.width = `${startPct}%`;
    if (maskR)   maskR.style.width = `${Math.max(0, 100 - endPct)}%`;
    if (selEl)   { selEl.style.left = `${startPct}%`; selEl.style.width = `${Math.max(0, endPct - startPct)}%`; }
    if (handleL) {
      handleL.style.left = `${startPct}%`;
      const tip = handleL.querySelector('.trim-handle-tip');
      if (tip) tip.textContent = _fmtTime(_startSec);
    }
    if (handleR) {
      handleR.style.left = `${endPct}%`;
      const tip = handleR.querySelector('.trim-handle-tip');
      if (tip) tip.textContent = _fmtTime(_endSec);
    }
  }
  if (playEl) playEl.style.left = `${playPct}%`;

  const inInput  = panel.querySelector('#trim-in-input');
  const outInput = panel.querySelector('#trim-out-input');
  const durEl    = panel.querySelector('#trim-sel-dur');
  if (inInput  && document.activeElement !== inInput)  inInput.value  = _fmtTime(_startSec);
  if (outInput && document.activeElement !== outInput) outInput.value = _fmtTime(_endSec);
  if (durEl) durEl.textContent = _fmtTime(Math.max(0, _endSec - _startSec));

  _syncPartsBands(panel);
  _syncPartsListTimes(panel);
  _drawWaveform(panel.querySelector('.trim-wave-canvas'), activePart ? activePart.color : color);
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
          <span class="trim-part-band-tag">${_esc(p.name)}</span>
        </div>
        <div class="trim-part-handle trim-part-handle--left" data-part-id="${p.id}" data-handle="left" title="${_esc(p.name)} Start">
          <span class="trim-handle-grip"></span>
          <span class="trim-handle-tip"></span>
        </div>
        <div class="trim-part-handle trim-part-handle--right" data-part-id="${p.id}" data-handle="right" title="${_esc(p.name)} End">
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
      if (tip) tip.textContent = _fmtTime(p.start);
    }
    if (hR) {
      hR.style.left = `${rightPct}%`;
      const tip = hR.querySelector('.trim-handle-tip');
      if (tip) tip.textContent = _fmtTime(p.end);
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
      rangeEl.innerHTML = `${_fmtTime(p.start)} &rarr; ${_fmtTime(p.end)} (${_fmtTime(p.end - p.start)})`;
    }
  });
}

function _renderPartsList(panel, color) {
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

  _syncTrimUI(panel, color);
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
          ${_esc(p.name)}
        </span>
        <span class="trim-part-range">${_fmtTime(p.start)} &rarr; ${_fmtTime(p.end)} (${_fmtTime(p.end - p.start)})</span>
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
      _startSec     = part.start;
      _endSec       = part.end;
      _playheadSec  = part.start;
      _syncTrimUI(panel, color);
    });
    row.querySelector('[data-act="play"]').addEventListener('click', () => {
      if (_isPlaying && _playingPartId === part.id) {
        _pausedPartId  = part.id;
        _pausedPartPos = _playheadSec;
        _stopPlayback({ keepPausedPart: true });
        return;
      }

      if (!_isPlaying && _pausedPartId === part.id) {
        _activePartId  = part.id;
        _startSec      = part.start;
        _endSec        = part.end;
        _playheadSec   = Math.max(part.start, Math.min(part.end - 0.05, _pausedPartPos));
        _pausedPartId  = null;
        _syncTrimUI(panel, color);
        _startPlayback(panel, color, part.id);
        return;
      }

      _stopPlayback();
      _activePartId = part.id;
      _startSec     = part.start;
      _endSec       = part.end;
      _playheadSec  = part.start;
      _syncTrimUI(panel, color);
      _startPlayback(panel, color, part.id);
    });
    row.querySelector('[data-act="del"]').addEventListener('click', () => {
      if (_playingPartId === part.id || _pausedPartId === part.id) {
        _stopPlayback();
      }
      _parts = _parts.filter((p) => p.id !== part.id);
      if (!_parts.length) {
        _stopPlayback();
        _partSeq      = 1;
        _activePartId = null;
        _trimMode     = 'single';
        _startSec     = 0;
        _endSec       = _duration;
        _playheadSec  = 0;
        panel.querySelectorAll('.trim-mode-btn').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.mode === 'single');
        });
        _renderPartsList(panel, color);
        return;
      }
      if (_activePartId === part.id) {
        _activePartId = _parts[_parts.length - 1].id;
      }
      _renderPartsList(panel, color);
    });
  });
  _syncPlaybackButtons();
}

function _startPlayback(panel, color, partId = null) {
  if (!_audioBuffer || !_audioCtx) {
    pushNotification({
      type: 'info',
      message: 'Audio preview is unavailable for this codec. Export still works.',
    });
    return;
  }

  if (_audioCtx.state === 'suspended') {
    _audioCtx.resume().catch(() => {});
  }

  _stopPlayback();
  _isPlaying     = true;
  _playingPartId = partId;
  _pausedPartId  = null;

  if (_playheadSec < _startSec || _playheadSec >= _endSec - 0.05) {
    _playheadSec = _startSec;
  }

  _syncPlaybackButtons();

  const launchFrom = (offsetSec) => {
    const dur = Math.max(0.05, _endSec - offsetSec);
    const src = _audioCtx.createBufferSource();
    src.buffer = _audioBuffer;
    src.connect(_audioCtx.destination);
    _sourceNode    = src;
    _playOriginCtx = _audioCtx.currentTime;
    _playOriginPos = offsetSec;

    src.onended = () => {
      if (!_isPlaying || _sourceNode !== src) return;
      if (_isLooping) {
        _playheadSec = _startSec;
        launchFrom(_startSec);
      } else {
        _playheadSec = _startSec;
        _stopPlayback();
        _syncTrimUI(panel, color);
      }
    };

    src.start(0, offsetSec, dur);
  };

  launchFrom(_playheadSec);

  const tick = () => {
    if (!_isPlaying) return;
    const elapsed = _audioCtx.currentTime - _playOriginCtx;
    _playheadSec = Math.min(_endSec, _playOriginPos + elapsed);
    const playEl = panel.querySelector('.trim-playhead');
    if (playEl && _duration > 0) {
      playEl.style.left = `${(_playheadSec / _duration) * 100}%`;
    }
    _rafId = requestAnimationFrame(tick);
  };
  _rafId = requestAnimationFrame(tick);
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
          <strong>${_trimExt.toUpperCase()}</strong> &middot; ${_fmtTime(_duration)} &middot; ${_fmtBytes(file.size)}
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

    <div class="trim-stage">
      <div class="trim-ruler" id="trim-ruler"></div>
      <div class="trim-wave-wrap" id="trim-wave-wrap">
        <canvas class="trim-wave-canvas"></canvas>
        <div class="trim-parts-bands" id="trim-parts-bands"></div>
        <div class="trim-mask trim-mask--left"></div>
        <div class="trim-mask trim-mask--right"></div>
        <div class="trim-selection"></div>
        <div class="trim-handle trim-handle--left" data-handle="left" title="Drag to set start time">
          <span class="trim-handle-grip"></span>
          <span class="trim-handle-tip">${_fmtTime(_startSec)}</span>
        </div>
        <div class="trim-handle trim-handle--right" data-handle="right" title="Drag to set end time">
          <span class="trim-handle-grip"></span>
          <span class="trim-handle-tip">${_fmtTime(_endSec)}</span>
        </div>
        <div class="trim-playhead"></div>
      </div>
    </div>

    <div class="trim-controls">
      <div class="trim-transport">
        <button type="button" class="trim-play-btn" id="trim-play-btn">
          ${_playIconSvg()}<span>Start</span>
        </button>
        <button type="button" class="trim-icon-btn" id="trim-loop-btn" title="Loop selection">
          Loop
        </button>
        <button type="button" class="trim-icon-btn" id="trim-reset-btn" title="Reset trim handles">
          Reset
        </button>
        <button type="button" class="trim-add-part-btn" id="trim-add-part-btn" style="display:none">
          + Add Part
        </button>
      </div>

      <div class="trim-times">
        <div class="trim-time-field">
          <span class="trim-time-label">In</span>
          <button type="button" class="trim-nudge-btn" data-nudge="in:-0.1" aria-label="Decrease start">&minus;</button>
          <input type="text" class="trim-time-input" id="trim-in-input" value="${_fmtTime(_startSec)}" spellcheck="false"/>
          <button type="button" class="trim-nudge-btn" data-nudge="in:0.1" aria-label="Increase start">+</button>
        </div>
        <div class="trim-time-field">
          <span class="trim-time-label">Out</span>
          <button type="button" class="trim-nudge-btn" data-nudge="out:-0.1" aria-label="Decrease end">&minus;</button>
          <input type="text" class="trim-time-input" id="trim-out-input" value="${_fmtTime(_endSec)}" spellcheck="false"/>
          <button type="button" class="trim-nudge-btn" data-nudge="out:0.1" aria-label="Increase end">+</button>
        </div>
        <span class="trim-duration-pill" title="Selected duration">
          Duration: <strong id="trim-sel-dur">${_fmtTime(_endSec - _startSec)}</strong>
        </span>
      </div>
    </div>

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
  _buildRuler(panel.querySelector('#trim-ruler'));
  _syncTrimUI(panel, color);

  requestAnimationFrame(() => {
    panel.classList.add('eb-panel--visible');
    _syncTrimUI(panel, color);
    setTimeout(() => {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  });

  const filenameInput = panel.querySelector('#trim-filename-input');
  if (filenameInput && _trimBaseName) {
    filenameInput.value = `${_trimBaseName}_trimmed`;
  }

  // Keep waveform crisp on resize
  const waveWrap = panel.querySelector('#trim-wave-wrap');
  if (window.ResizeObserver && waveWrap) {
    _resizeObserver = new ResizeObserver(() => _syncTrimUI(panel, color));
    _resizeObserver.observe(waveWrap);
  }

  // Drag handles & playhead scrubbing
  let dragMode = null; // 'left' | 'right' | 'scrub'
  let dragPartId = null;
  const secFromClientX = (clientX) => {
    const rect = waveWrap.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return ratio * _duration;
  };

  waveWrap.addEventListener('pointerdown', (e) => {
    const partHandle = e.target.closest('.trim-part-handle');
    const singleHandle = e.target.closest('.trim-handle');
    if (partHandle && _trimMode === 'parts') {
      dragMode   = partHandle.dataset.handle;
      dragPartId = Number(partHandle.dataset.partId);
      _activePartId = dragPartId;
      partHandle.classList.add('is-dragging');
      _syncTrimUI(panel, color);
    } else if (singleHandle && _trimMode === 'single') {
      dragMode   = singleHandle.dataset.handle;
      dragPartId = null;
      singleHandle.classList.add('is-dragging');
    } else {
      dragMode   = 'scrub';
      dragPartId = null;
      const clickSec = secFromClientX(e.clientX);
      if (_trimMode === 'parts' && _parts.length) {
        const active = _getActivePart();
        const inActive = active && clickSec >= active.start && clickSec <= active.end;
        if (!inActive) {
          const hit = [..._parts].reverse().find((p) => clickSec >= p.start && clickSec <= p.end);
          if (hit) {
            _activePartId = hit.id;
            _startSec     = hit.start;
            _endSec       = hit.end;
          }
        }
      }
      _playheadSec = Math.max(_startSec, Math.min(_endSec, clickSec));
      if (_isPlaying) _startPlayback(panel, color, _playingPartId);
      else _syncTrimUI(panel, color);
    }
    waveWrap.setPointerCapture(e.pointerId);
  });

  waveWrap.addEventListener('pointermove', (e) => {
    if (!dragMode) return;
    const t = secFromClientX(e.clientX);
    if (dragPartId !== null && _trimMode === 'parts') {
      const part = _parts.find((p) => p.id === dragPartId);
      if (!part) return;
      if (dragMode === 'left') {
        part.start = Math.max(0, Math.min(part.end - MIN_TRIM_GAP, t));
        if (_playheadSec < part.start) _playheadSec = part.start;
      } else if (dragMode === 'right') {
        part.end = Math.min(_duration, Math.max(part.start + MIN_TRIM_GAP, t));
        if (_playheadSec > part.end) _playheadSec = part.end;
      }
    } else if (dragMode === 'left') {
      _startSec = Math.max(0, Math.min(_endSec - MIN_TRIM_GAP, t));
      if (_playheadSec < _startSec) _playheadSec = _startSec;
    } else if (dragMode === 'right') {
      _endSec = Math.min(_duration, Math.max(_startSec + MIN_TRIM_GAP, t));
      if (_playheadSec > _endSec) _playheadSec = _endSec;
    } else if (dragMode === 'scrub') {
      _playheadSec = Math.max(_startSec, Math.min(_endSec, t));
    }
    _syncTrimUI(panel, color);
  });

  const endDrag = (e) => {
    if (!dragMode) return;
    panel.querySelectorAll('.trim-handle.is-dragging, .trim-part-handle.is-dragging').forEach((h) => h.classList.remove('is-dragging'));
    if (dragMode === 'scrub' && _isPlaying) {
      _startPlayback(panel, color, _playingPartId);
    }
    dragMode   = null;
    dragPartId = null;
    try { waveWrap.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  waveWrap.addEventListener('pointerup', endDrag);
  waveWrap.addEventListener('pointercancel', endDrag);

  // Transport controls
  panel.querySelector('#trim-play-btn').addEventListener('click', () => {
    if (_isPlaying) {
      _stopPlayback();
    } else {
      _startPlayback(panel, color, null);
    }
  });

  const loopBtn = panel.querySelector('#trim-loop-btn');
  loopBtn.addEventListener('click', () => {
    _isLooping = !_isLooping;
    loopBtn.classList.toggle('is-active', _isLooping);
  });

  panel.querySelector('#trim-reset-btn').addEventListener('click', () => {
    _stopPlayback();
    const activePart = _getActivePart();
    if (activePart) {
      activePart.start = 0;
      activePart.end   = _duration;
    }
    _startSec    = 0;
    _endSec      = _duration;
    _playheadSec = 0;
    _syncTrimUI(panel, color);
  });

  // Nudge & manual timecode inputs
  panel.querySelectorAll('.trim-nudge-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [which, deltaStr] = btn.dataset.nudge.split(':');
      const delta = parseFloat(deltaStr);
      const activePart = _getActivePart();
      if (which === 'in') {
        const next = Math.max(0, Math.min(_endSec - MIN_TRIM_GAP, _startSec + delta));
        if (activePart) activePart.start = next;
        _startSec = next;
        if (_playheadSec < _startSec) _playheadSec = _startSec;
      } else {
        const next = Math.min(_duration, Math.max(_startSec + MIN_TRIM_GAP, _endSec + delta));
        if (activePart) activePart.end = next;
        _endSec = next;
        if (_playheadSec > _endSec) _playheadSec = _endSec;
      }
      _syncTrimUI(panel, color);
    });
  });

  const inInput  = panel.querySelector('#trim-in-input');
  const outInput = panel.querySelector('#trim-out-input');
  inInput.addEventListener('change', () => {
    const val = _parseTime(inInput.value);
    if (!Number.isNaN(val)) {
      const next = Math.max(0, Math.min(_endSec - MIN_TRIM_GAP, val));
      const activePart = _getActivePart();
      if (activePart) activePart.start = next;
      _startSec = next;
      if (_playheadSec < _startSec) _playheadSec = _startSec;
    }
    _syncTrimUI(panel, color);
  });
  outInput.addEventListener('change', () => {
    const val = _parseTime(outInput.value);
    if (!Number.isNaN(val)) {
      const next = Math.min(_duration, Math.max(_startSec + MIN_TRIM_GAP, val));
      const activePart = _getActivePart();
      if (activePart) activePart.end = next;
      _endSec = next;
      if (_playheadSec > _endSec) _playheadSec = _endSec;
    }
    _syncTrimUI(panel, color);
  });

  // Change file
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

  // Mode switching (Single Cut vs Parts ZIP)
  panel.querySelectorAll('.trim-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      _trimMode = btn.dataset.mode;
      panel.querySelectorAll('.trim-mode-btn').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.mode === _trimMode);
      });
      if (_trimMode === 'parts' && !_parts.length) {
        _addFullPart();
      }
      _renderPartsList(panel, color);
    });
  });

  // Add Part — spawns a fresh full-width colored bar across the waveform
  panel.querySelector('#trim-add-part-btn').addEventListener('click', () => {
    _addFullPart();
    _renderPartsList(panel, color);
  });

  // Submit Trim (Single Cut or Parts ZIP)
  panel.querySelector('#trim-submit-btn').addEventListener('click', () => {
    if (!_trimFile) return;
    if (_trimMode === 'parts') {
      if (!_parts.length) {
        pushNotification({ type: 'warning', message: 'Add at least one part before exporting.' });
        return;
      }
      _stopPlayback();
      const outName = (filenameInput ? filenameInput.value.trim() : '') || `${_trimBaseName}_parts`;
      const partsCopy = _parts.map((p) => ({ name: p.name, start: p.start, end: p.end }));
      document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
      _submitTrimParts(_trimFile, partsCopy, outName);
      return;
    }
    _stopPlayback();
    const outName = (filenameInput ? filenameInput.value.trim() : '') || `${_trimBaseName}_trimmed`;
    document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    _submitTrim(_trimFile, _startSec, _endSec, outName);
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
    await _decodeAudioFile(file);
  } catch (err) {
    resetZoneContent(zone);
    pushNotification({ type: 'error', message: `Could not load audio: ${err.message}` });
    return;
  }

  resetZoneContent(zone);
  _trimFile     = file;
  _trimBaseName = file.name.replace(/\.[^.]+$/, '');
  _trimExt      = (file.name.split('.').pop() || 'mp3').toLowerCase();
  _startSec     = 0;
  _endSec       = _duration;
  _playheadSec  = 0;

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
