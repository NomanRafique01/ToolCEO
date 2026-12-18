/**
 * tools/audio/audio_recorder.js
 *
 * Audio Recorder Studio embedded inside #drop-zone, matching ToolCEO's theme.
 * Includes custom UI dropdowns, custom preview player, and Background Mode
 * (auto-minimizes app + spawns a top-right floating waveform pill + lock-screen wake lock).
 */

import { getActiveTool, setActiveTool, setBgJob, getBgJob, syncBgJobBar, clearBgJob } from '../../scripts/toolstate.js';
import { pushNotification } from '../../scripts/notificationStore.js';
import {
  showProgress,
  updateProgress,
  resetZoneContent,
  showDownload,
  showError,
} from '../shared/progress.js';

const BACKEND = 'http://127.0.0.1:8765';
const OUTPUT_FORMATS = ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac', 'opus'];

let _stream         = null;
let _mediaRecorder  = null;
let _chunks         = [];
let _recordings     = []; // [{ id, blob, url, durationSec, name }]
let _recSeq         = 1;
let _activeAudioEl  = null;
let _audioCtx       = null;
let _analyser       = null;
let _freqData       = null;
let _timeData       = null;
let _rafId          = 0;
let _timerId        = 0;
let _state          = 'idle'; // 'idle' | 'recording' | 'paused' | 'ready'
let _elapsedMs      = 0;
let _lastTickAt     = 0;
let _selectedDevice = '';
let _selectedFormat = 'mp3';
let _smoothBars     = new Array(161).fill(0.06);
let _docClickClose  = null;
let _recorderTool   = null;
let _onPanelRefresh = null;
let _stopFinalized  = false;
let _activeTogglePause = null;
let _activeStopRec     = null;

function _esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _fmtClock(ms) {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((totalSec * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function _fmtShort(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function _defaultFileName() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `recording_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function _computeVoiceLevel() {
  if (!_analyser || !_freqData || _state !== 'recording') return 0.1;
  _analyser.getByteFrequencyData(_freqData);
  let sum = 0;
  const len = Math.min(_freqData.length, 48);
  for (let i = 0; i < len; i++) sum += _freqData[i];
  return Math.max(0.12, Math.min(1, sum / (len * 110)));
}

function _removeMiniWidget() {
  const el = document.getElementById('rec-mini-pill');
  if (el) el.remove();
}

function _updateMiniWidget() {
  const pill = document.getElementById('rec-mini-pill');
  if (!pill) return;
  const paused = _state === 'paused';
  const dot = pill.querySelector('.rec-mini-dot');
  const wave = pill.querySelector('.rec-mini-wave');
  const timer = pill.querySelector('.rec-mini-timer');
  const pauseBtn = pill.querySelector('#rec-mini-pause');
  if (dot) dot.classList.toggle('is-paused', paused);
  if (wave) wave.classList.toggle('is-paused', paused);
  if (timer) timer.textContent = _fmtShort(_elapsedMs / 1000);
  if (pauseBtn) {
    pauseBtn.title = paused ? 'Resume' : 'Pause';
    pauseBtn.innerHTML = paused
      ? '<svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.8v10.4a.6.6 0 0 0 .92.5l8.4-5.2a.6.6 0 0 0 0-1l-8.4-5.2A.6.6 0 0 0 4 2.8Z"/></svg>'
      : '<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><rect x="3.5" y="2.5" width="3.2" height="11" rx="0.8"/><rect x="9.3" y="2.5" width="3.2" height="11" rx="0.8"/></svg>';
  }

  const lvl = _computeVoiceLevel();
  const weights = [0.45, 0.72, 0.95, 0.65, 1.0, 0.8, 0.55, 0.4];
  pill.querySelectorAll('.rec-mini-bar').forEach((bar, i) => {
    if (paused) {
      bar.style.height = '4px';
    } else {
      const jitter = 0.75 + Math.random() * 0.45;
      bar.style.height = `${Math.max(4, Math.min(20, Math.round(4 + lvl * 16 * weights[i] * jitter)))}px`;
    }
  });
}

function _showMiniWidget() {
  if (_state !== 'recording' && _state !== 'paused') {
    _removeMiniWidget();
    return;
  }
  let pill = document.getElementById('rec-mini-pill');
  if (pill) {
    _updateMiniWidget();
    return;
  }
  const color = _recorderTool?.color || '#38BDF8';
  pill = document.createElement('div');
  pill.id = 'rec-mini-pill';
  pill.className = 'rec-mini-pill';
  pill.style.setProperty('--eb-color', color);
  pill.innerHTML = `
    <span class="rec-mini-dot"></span>
    <div class="rec-mini-wave" aria-hidden="true">
      <span class="rec-mini-bar"></span>
      <span class="rec-mini-bar"></span>
      <span class="rec-mini-bar"></span>
      <span class="rec-mini-bar"></span>
      <span class="rec-mini-bar"></span>
      <span class="rec-mini-bar"></span>
      <span class="rec-mini-bar"></span>
      <span class="rec-mini-bar"></span>
    </div>
    <span class="rec-mini-timer">${_fmtShort(_elapsedMs / 1000)}</span>
    <div class="rec-mini-actions">
      <button type="button" class="rec-mini-btn" id="rec-mini-pause" title="Pause"></button>
      <button type="button" class="rec-mini-btn rec-mini-btn--stop" id="rec-mini-stop" title="Stop Recording">
        <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><rect x="3" y="3" width="10" height="10" rx="1.5"/></svg>
      </button>
      <button type="button" class="rec-mini-btn" id="rec-mini-open" title="Open Audio Recorder">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
        </svg>
      </button>
    </div>
  `;
  document.body.appendChild(pill);

  // Draggable inside app window
  let drag = null;
  pill.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const rect = pill.getBoundingClientRect();
    drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    pill.classList.add('is-dragging');
    pill.setPointerCapture(e.pointerId);
  });
  pill.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const maxX = window.innerWidth - pill.offsetWidth - 8;
    const maxY = window.innerHeight - pill.offsetHeight - 8;
    const x = Math.max(8, Math.min(maxX, e.clientX - drag.dx));
    const y = Math.max(40, Math.min(maxY, e.clientY - drag.dy));
    pill.style.left = `${x}px`;
    pill.style.top  = `${y}px`;
    pill.style.right = 'auto';
  });
  const endDrag = (e) => {
    if (!drag) return;
    drag = null;
    pill.classList.remove('is-dragging');
    try { pill.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  pill.addEventListener('pointerup', endDrag);
  pill.addEventListener('pointercancel', endDrag);

  pill.querySelector('#rec-mini-pause').addEventListener('click', () => {
    if (_activeTogglePause) _activeTogglePause();
    _updateMiniWidget();
  });
  pill.querySelector('#rec-mini-stop').addEventListener('click', () => {
    if (_activeStopRec) _activeStopRec();
    _removeMiniWidget();
  });
  pill.querySelector('#rec-mini-open').addEventListener('click', () => {
    if (_recorderTool) {
      document.dispatchEvent(new CustomEvent('bg-job-switch', { detail: { tool: _recorderTool } }));
    }
  });

  _updateMiniWidget();
}

function _cleanupStream() {
  if (_rafId) { cancelAnimationFrame(_rafId); _rafId = 0; }
  if (_timerId) { clearInterval(_timerId); _timerId = 0; }
  if (_stream) {
    _stream.getTracks().forEach((t) => t.stop());
    _stream = null;
  }
  if (_audioCtx && _audioCtx.state !== 'closed') {
    _audioCtx.close().catch(() => {});
  }
  _audioCtx = null;
  _analyser = null;
  _freqData = null;
  _timeData = null;
  window.toolceo?.disableRecorderWakeLock?.().catch(() => {});
}

export function isAudioRecordingActive() {
  return _state === 'recording' || _state === 'paused';
}

export function detachAudioRecorderPanel() {
  if (_rafId) { cancelAnimationFrame(_rafId); _rafId = 0; }
  if (_docClickClose) {
    document.removeEventListener('click', _docClickClose);
    _docClickClose = null;
  }
  const panel = document.getElementById('audio-recorder-panel');
  if (panel) panel.remove();

  const zone = document.getElementById('drop-zone');
  if (zone) {
    zone.classList.remove('dz-has-recorder');
    resetZoneContent(zone);
  }
  _showMiniWidget();
}

export function removeAudioRecorderPanel() {
  if (_state === 'recording' || _state === 'paused') {
    try { _mediaRecorder?.stop(); } catch { /* ignore */ }
  }
  _cleanupStream();
  _removeMiniWidget();
  if (_activeAudioEl) {
    _activeAudioEl.pause();
    _activeAudioEl = null;
  }
  _recordings.forEach((r) => {
    if (r.url) URL.revokeObjectURL(r.url);
  });
  _recordings = [];
  _recSeq     = 1;
  if (_docClickClose) {
    document.removeEventListener('click', _docClickClose);
    _docClickClose = null;
  }

  _mediaRecorder = null;
  _chunks        = [];
  _state         = 'idle';
  _elapsedMs     = 0;

  const panel = document.getElementById('audio-recorder-panel');
  if (panel) panel.remove();

  const zone = document.getElementById('drop-zone');
  if (zone) {
    zone.classList.remove('dz-has-recorder');
    resetZoneContent(zone);
  }
}

function _drawLiveMeter(canvas, color) {
  if (!canvas) return;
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

  const midY = h / 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = Math.max(1, dpr);
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(w, midY);
  ctx.stroke();

  const bars = 161; // dense trimmer-style bars, odd count for exact center symmetry
  const midIdx = (bars - 1) / 2;
  const step = w / bars;
  const barW = Math.max(1.5 * dpr, step * 0.62);
  const maxAmp = h * 0.43;

  if (_analyser && _freqData && _state === 'recording') {
    _analyser.getByteFrequencyData(_freqData);
    if (_timeData) _analyser.getByteTimeDomainData(_timeData);
  }

  let voiceEnergy = 0;
  if (_timeData && _state === 'recording') {
    let sumSq = 0;
    for (let k = 0; k < _timeData.length; k++) {
      const v = (_timeData[k] - 128) / 128;
      sumSq += v * v;
    }
    voiceEnergy = Math.min(1, Math.sqrt(sumSq / _timeData.length) * 4.5);
  }

  const nowSec = performance.now() * 0.006;

  for (let i = 0; i < bars; i++) {
    const dist = Math.abs(i - midIdx) / midIdx; // 0 at center, 1 at edges
    let target = 0.06;

    if (_freqData && _state === 'recording') {
      const bin = Math.min(_freqData.length - 1, Math.floor(dist * (_freqData.length * 0.45)));
      const freqAmp = _freqData[bin] / 255;
      const waveRipple = 0.55 + 0.45 * Math.sin(dist * 10 - nowSec * 1.4);
      const combined = Math.max(freqAmp * 0.85, voiceEnergy * waveRipple * (1 - dist * 0.35));
      target = Math.max(0.06, Math.min(1, Math.pow(combined, 0.8)));
    } else if (_state === 'paused') {
      target = 0.08 + 0.14 * (1 - dist);
    } else {
      // Dense trimmer-style center-symmetric waveform silhouette when idle/ready
      const env = Math.pow(1 - dist * 0.75, 1.1);
      const tex = 0.45 + 0.55 * Math.abs(Math.sin(i * 0.42) * Math.cos(i * 0.17));
      target = Math.max(0.06, env * tex * 0.48);
    }

    _smoothBars[i] = _state === 'recording'
      ? (_smoothBars[i] || 0.06) * 0.32 + target * 0.68
      : target;

    const barH = Math.max(3 * dpr, _smoothBars[i] * maxAmp);
    const x = i * step + (step - barW) * 0.5;

    ctx.globalAlpha = _state === 'recording' ? (1 - dist * 0.16) : 0.36;
    ctx.fillStyle = color;

    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, midY - barH, barW, barH * 2, barW * 0.5);
    } else {
      ctx.rect(x, midY - barH, barW, barH * 2);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function _buildDropdown(rootEl, items, currentValue, onChange) {
  const trigger = rootEl.querySelector('.rec-dropdown-trigger');
  const labelEl = rootEl.querySelector('.rec-dropdown-label');
  const menuEl  = rootEl.querySelector('.rec-dropdown-menu');

  const activeItem = items.find((it) => it.value === currentValue) || items[0];
  if (activeItem && labelEl) labelEl.textContent = activeItem.label;

  menuEl.innerHTML = items.map((it) => `
    <button type="button" class="rec-dropdown-item${it.value === (activeItem?.value ?? '') ? ' is-selected' : ''}" data-val="${_esc(it.value)}">
      <span class="rec-dropdown-item-text">${_esc(it.label)}</span>
    </button>
  `).join('');

  menuEl.querySelectorAll('.rec-dropdown-item').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const val = btn.dataset.val;
      const chosen = items.find((it) => it.value === val);
      if (chosen && labelEl) labelEl.textContent = chosen.label;
      menuEl.querySelectorAll('.rec-dropdown-item').forEach((b) => b.classList.toggle('is-selected', b === btn));
      rootEl.classList.remove('is-open');
      onChange(val);
    });
  });

  if (!trigger.dataset.bound) {
    trigger.dataset.bound = '1';
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (trigger.disabled) return;
      const wasOpen = rootEl.classList.contains('is-open');
      document.querySelectorAll('.rec-dropdown.is-open').forEach((d) => d.classList.remove('is-open'));
      if (!wasOpen) rootEl.classList.add('is-open');
    });
  }
}

async function _populateDeviceDropdown(deviceDropEl) {
  const fallback = [{ value: '', label: 'Default Microphone' }];
  if (!navigator.mediaDevices?.enumerateDevices) {
    _buildDropdown(deviceDropEl, fallback, _selectedDevice, (v) => { _selectedDevice = v; });
    return;
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs  = devices.filter((d) => d.kind === 'audioinput');
    const items = inputs.length
      ? inputs.map((d, i) => ({ value: d.deviceId, label: d.label || `Microphone ${i + 1}` }))
      : fallback;
    if (!items.some((it) => it.value === _selectedDevice)) {
      _selectedDevice = items[0].value;
    }
    _buildDropdown(deviceDropEl, items, _selectedDevice, (v) => { _selectedDevice = v; });
  } catch {
    _buildDropdown(deviceDropEl, fallback, _selectedDevice, (v) => { _selectedDevice = v; });
  }
}

export function openAudioRecorderStudio(onBack) {
  _removeMiniWidget();
  const existing = document.getElementById('audio-recorder-panel');
  if (existing) return;

  const zone = document.getElementById('drop-zone');
  if (!zone) return;

  const tool  = getActiveTool() || _recorderTool;
  if (tool) _recorderTool = tool;
  const color = tool?.color || '#38BDF8';

  zone.classList.add('dz-has-recorder');
  zone.style.setProperty('--eb-color', color);

  const panel = document.createElement('div');
  panel.id        = 'audio-recorder-panel';
  panel.className = 'rec-panel';
  panel.style.setProperty('--eb-color', color);

  panel.innerHTML = `
    <div class="eb-header">
      <span class="eb-header-badge">
        <span class="rec-status-dot" id="rec-status-dot"></span>
        <span class="eb-header-text">
          <strong>Audio Recorder</strong>
        </span>
      </span>
    </div>

    <div class="rec-stage">
      <div class="rec-stage-top">
        <span class="rec-timer-display" id="rec-timer">00:00.0</span>
        <span class="rec-state-label" id="rec-state-label">Ready</span>
      </div>
      <canvas class="rec-canvas" id="rec-canvas"></canvas>
    </div>

    <div class="rec-toolbar">
      <div class="rec-controls-left">
        <button type="button" class="rec-btn-primary" id="rec-start-btn">Start Recording</button>
        <button type="button" class="rec-btn-secondary" id="rec-pause-btn" style="display:none">Pause</button>
        <button type="button" class="rec-btn-primary is-stop" id="rec-stop-btn" style="display:none">Stop</button>
      </div>

      <div class="rec-controls-right">
        <div class="rec-dropdown" id="rec-device-dropdown">
          <button type="button" class="rec-dropdown-trigger" id="rec-device-trigger" title="Select Microphone">
            <span class="rec-dropdown-label">Default Microphone</span>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>
          </button>
          <div class="rec-dropdown-menu"></div>
        </div>

        <div class="rec-dropdown" id="rec-format-dropdown">
          <button type="button" class="rec-dropdown-trigger" id="rec-format-trigger" title="Output Format">
            <span class="rec-dropdown-label">MP3</span>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>
          </button>
          <div class="rec-dropdown-menu"></div>
        </div>
      </div>
    </div>

    <div class="rec-export-box" id="rec-export-box" style="display:none">
      <div class="rec-queue-head">
        <span>Recordings (<span id="rec-queue-count">0</span>)</span>
        <button type="button" class="rec-btn-secondary" id="rec-clear-all-btn">Clear All</button>
      </div>
      <div class="rec-queue-list" id="rec-queue-list"></div>
    </div>
  `;

  zone.appendChild(panel);
  requestAnimationFrame(() => {
    panel.classList.add('eb-panel--visible');
    _drawLiveMeter(panel.querySelector('#rec-canvas'), color);
    document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
  });

  const dotEl       = panel.querySelector('#rec-status-dot');
  const timerEl     = panel.querySelector('#rec-timer');
  const stateEl     = panel.querySelector('#rec-state-label');
  const canvasEl    = panel.querySelector('#rec-canvas');
  const startBtn    = panel.querySelector('#rec-start-btn');
  const pauseBtn    = panel.querySelector('#rec-pause-btn');
  const stopBtn     = panel.querySelector('#rec-stop-btn');
  const deviceDrop  = panel.querySelector('#rec-device-dropdown');
  const deviceTrig  = panel.querySelector('#rec-device-trigger');
  const formatDrop  = panel.querySelector('#rec-format-dropdown');
  const formatTrig  = panel.querySelector('#rec-format-trigger');
  const exportBox   = panel.querySelector('#rec-export-box');
  const queueCount  = panel.querySelector('#rec-queue-count');
  const queueList   = panel.querySelector('#rec-queue-list');
  const clearAllBtn = panel.querySelector('#rec-clear-all-btn');

  _docClickClose = () => {
    document.querySelectorAll('.rec-dropdown.is-open').forEach((d) => d.classList.remove('is-open'));
  };
  document.addEventListener('click', _docClickClose);

  const renderQueue = () => {
    queueCount.textContent = String(_recordings.length);
    exportBox.style.display = _recordings.length ? '' : 'none';
    queueList.classList.toggle('is-scrollable', _recordings.length > 2);

    if (!_recordings.length) {
      queueList.innerHTML = '';
      return;
    }

    const playSvg  = '<svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.8v10.4a.6.6 0 0 0 .92.5l8.4-5.2a.6.6 0 0 0 0-1l-8.4-5.2A.6.6 0 0 0 4 2.8Z"/></svg>';
    const pauseSvg = '<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><rect x="3.5" y="2.8" width="3.2" height="10.4" rx="0.8"/><rect x="9.3" y="2.8" width="3.2" height="10.4" rx="0.8"/></svg>';

    queueList.innerHTML = _recordings.map((rec) => `
      <div class="rec-queue-item" data-rec-id="${rec.id}">
        <div class="rec-custom-player">
          <button type="button" class="rec-player-play" data-act="play" title="Play / Pause">${playSvg}</button>
          <div class="rec-player-track" data-act="track">
            <div class="rec-player-fill"></div>
          </div>
          <span class="rec-player-time">00:00 / ${_fmtShort(rec.durationSec)}</span>
          <button type="button" class="rec-item-remove" data-act="remove" title="Remove recording" aria-label="Remove recording">&times;</button>
        </div>
        <div class="rec-item-actions">
          <input class="eb-filename-input" data-act="name" type="text" value="${_esc(rec.name)}" placeholder="Output filename" maxlength="120" spellcheck="false"/>
          <span class="eb-filename-ext">.${_selectedFormat}</span>
          <button type="button" class="rec-item-save-btn" data-act="save">Save</button>
        </div>
        <audio preload="metadata" src="${rec.url}" style="display:none"></audio>
      </div>
    `).join('');

    queueList.querySelectorAll('.rec-queue-item').forEach((row) => {
      const rec = _recordings.find((r) => r.id === Number(row.dataset.recId));
      if (!rec) return;

      const audioEl   = row.querySelector('audio');
      const playBtn   = row.querySelector('[data-act="play"]');
      const trackEl   = row.querySelector('[data-act="track"]');
      const fillEl    = row.querySelector('.rec-player-fill');
      const timeEl    = row.querySelector('.rec-player-time');
      const nameIn    = row.querySelector('[data-act="name"]');
      const removeBtn = row.querySelector('[data-act="remove"]');
      const saveBtn   = row.querySelector('[data-act="save"]');

      const syncTime = () => {
        const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : rec.durationSec;
        const cur = audioEl.currentTime || 0;
        const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
        fillEl.style.width = `${pct}%`;
        timeEl.textContent = `${_fmtShort(cur)} / ${_fmtShort(dur)}`;
      };

      audioEl.addEventListener('play', () => {
        if (_activeAudioEl && _activeAudioEl !== audioEl) _activeAudioEl.pause();
        _activeAudioEl = audioEl;
        playBtn.innerHTML = pauseSvg;
      });
      audioEl.addEventListener('pause', () => {
        playBtn.innerHTML = playSvg;
      });
      audioEl.addEventListener('ended', () => {
        playBtn.innerHTML = playSvg;
        fillEl.style.width = '0%';
      });
      audioEl.addEventListener('timeupdate', syncTime);
      audioEl.addEventListener('loadedmetadata', syncTime);

      playBtn.addEventListener('click', () => {
        if (audioEl.paused) audioEl.play().catch(() => {});
        else audioEl.pause();
      });

      trackEl.addEventListener('click', (e) => {
        const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : rec.durationSec;
        if (!dur) return;
        const rect = trackEl.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        audioEl.currentTime = ratio * dur;
        syncTime();
      });

      nameIn.addEventListener('input', () => {
        rec.name = nameIn.value;
      });

      removeBtn.addEventListener('click', () => {
        audioEl.pause();
        if (rec.url) URL.revokeObjectURL(rec.url);
        _recordings = _recordings.filter((r) => r.id !== rec.id);
        if (!_recordings.length && _state === 'ready') _state = 'idle';
        renderQueue();
        syncUI();
      });

      saveBtn.addEventListener('click', () => {
        audioEl.pause();
        const targetFmt = _selectedFormat || 'mp3';
        const outName   = (nameIn.value || '').trim() || rec.name || _defaultFileName();
        document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
        _submitRecordedAudio(rec.blob, targetFmt, outName);
      });
    });
  };

  clearAllBtn.addEventListener('click', () => {
    if (_activeAudioEl) { _activeAudioEl.pause(); _activeAudioEl = null; }
    _recordings.forEach((r) => { if (r.url) URL.revokeObjectURL(r.url); });
    _recordings = [];
    if (_state === 'ready') _state = 'idle';
    renderQueue();
    syncUI();
  });

  _buildDropdown(
    formatDrop,
    OUTPUT_FORMATS.map((f) => ({ value: f, label: f.toUpperCase() })),
    _selectedFormat,
    (val) => {
      _selectedFormat = val;
      queueList.querySelectorAll('.eb-filename-ext').forEach((el) => {
        el.textContent = `.${val}`;
      });
    },
  );
  _populateDeviceDropdown(deviceDrop);

  const syncUI = () => {
    const isRec    = _state === 'recording';
    const isPaused = _state === 'paused';
    const isActive = isRec || isPaused;

    dotEl.classList.toggle('is-recording', isRec);
    dotEl.classList.toggle('is-paused', isPaused);
    timerEl.textContent = _fmtClock(_elapsedMs);
    stateEl.textContent = isRec ? 'Recording' : (isPaused ? 'Paused' : (_recordings.length ? 'Recorded' : 'Ready'));

    startBtn.style.display  = isActive ? 'none' : '';
    pauseBtn.style.display  = isActive ? '' : 'none';
    stopBtn.style.display   = isActive ? '' : 'none';
    deviceTrig.disabled     = isActive;
    formatTrig.disabled     = isActive;

    pauseBtn.textContent = isPaused ? 'Resume' : 'Pause';
    exportBox.style.display = _recordings.length ? '' : 'none';
  };

  const togglePause = () => {
    if (!_mediaRecorder || (_state !== 'recording' && _state !== 'paused')) return;
    if (_state === 'recording') {
      try {
        if (_mediaRecorder.state === 'recording') _mediaRecorder.pause();
      } catch { /* ignore */ }
      _state = 'paused';
      syncUI();
      _updateMiniWidget();
    } else if (_state === 'paused') {
      try {
        if (_mediaRecorder.state === 'paused') _mediaRecorder.resume();
      } catch { /* ignore */ }
      _lastTickAt = performance.now();
      _state = 'recording';
      syncUI();
      _updateMiniWidget();
      const resumeLoop = () => {
        const activePanel = document.getElementById('audio-recorder-panel');
        if (!activePanel) return;
        _drawLiveMeter(activePanel.querySelector('#rec-canvas'), color);
        if (_state === 'recording' || _state === 'paused') {
          _rafId = requestAnimationFrame(resumeLoop);
        }
      };
      if (!_rafId) _rafId = requestAnimationFrame(resumeLoop);
    }
  };

  const finalizeRecording = () => {
    if (_stopFinalized) return;
    _stopFinalized = true;
    _cleanupStream();
    _removeMiniWidget();
    if (_chunks.length) {
      const blob = new Blob(_chunks, { type: _mediaRecorder?.mimeType || 'audio/webm' });
      const url  = URL.createObjectURL(blob);
      _recordings.unshift({
        id: _recSeq++,
        blob,
        url,
        durationSec: _elapsedMs / 1000,
        name: _defaultFileName(),
      });
    }
    _mediaRecorder = null;
    _state = _recordings.length ? 'ready' : 'idle';
    if (_onPanelRefresh) _onPanelRefresh();
  };

  const stopRecording = () => {
    if (_state !== 'recording' && _state !== 'paused') return;
    if (!_mediaRecorder || _mediaRecorder.state === 'inactive') {
      finalizeRecording();
      return;
    }
    try {
      if (_mediaRecorder.state === 'recording') {
        _mediaRecorder.requestData();
      }
    } catch { /* ignore */ }
    try {
      _mediaRecorder.stop();
    } catch {
      finalizeRecording();
      return;
    }
    setTimeout(() => {
      if (!_stopFinalized && (_state === 'recording' || _state === 'paused')) {
        finalizeRecording();
      }
    }, 350);
  };

  _activeTogglePause = togglePause;
  _activeStopRec     = stopRecording;

  _onPanelRefresh = () => {
    if (!document.getElementById('audio-recorder-panel')) return;
    renderQueue();
    syncUI();
    _drawLiveMeter(canvasEl, color);
  };

  // Reattach live UI if recording was already running in background
  _onPanelRefresh();
  if (_state === 'recording' || _state === 'paused') {
    const reattachLoop = () => {
      if (!document.getElementById('audio-recorder-panel')) return;
      timerEl.textContent = _fmtClock(_elapsedMs);
      _drawLiveMeter(canvasEl, color);
      if (_state === 'recording' || _state === 'paused') {
        _rafId = requestAnimationFrame(reattachLoop);
      }
    };
    _rafId = requestAnimationFrame(reattachLoop);
  }

  startBtn.addEventListener('click', async () => {
    if (_state === 'recording' || _state === 'paused') return;
    if (_activeAudioEl) { _activeAudioEl.pause(); }
    _chunks        = [];
    _elapsedMs     = 0;
    _stopFinalized = false;

    try {
      const constraints = {
        audio: _selectedDevice ? { deviceId: { exact: _selectedDevice } } : true,
      };
      _stream = await navigator.mediaDevices.getUserMedia(constraints);
      await _populateDeviceDropdown(deviceDrop);
    } catch (err) {
      pushNotification({ type: 'error', message: `Microphone access failed: ${err.message}` });
      return;
    }

    if (window.toolceo?.enableRecorderWakeLock) {
      await window.toolceo.enableRecorderWakeLock().catch(() => {});
    }

    const Ctx = window.AudioContext || window.webkitAudioContext;
    _audioCtx = new Ctx();
    const srcNode = _audioCtx.createMediaStreamSource(_stream);
    _analyser = _audioCtx.createAnalyser();
    _analyser.fftSize = 256;
    _freqData = new Uint8Array(_analyser.frequencyBinCount);
    _timeData = new Uint8Array(_analyser.fftSize);
    srcNode.connect(_analyser);

    const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    _mediaRecorder = mimeType ? new MediaRecorder(_stream, { mimeType }) : new MediaRecorder(_stream);

    _mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) _chunks.push(e.data);
    };

    _mediaRecorder.onstop = finalizeRecording;

    _mediaRecorder.start(250);
    _state      = 'recording';
    _lastTickAt = performance.now();
    syncUI();

    _timerId = setInterval(() => {
      const now = performance.now();
      if (_state === 'recording') {
        _elapsedMs += now - _lastTickAt;
        const tEl = document.getElementById('rec-timer');
        if (tEl) tEl.textContent = _fmtClock(_elapsedMs);
        _updateMiniWidget();
      }
      _lastTickAt = now;
    }, 100);

    const renderLoop = () => {
      const activePanel = document.getElementById('audio-recorder-panel');
      if (!activePanel) return;
      _drawLiveMeter(activePanel.querySelector('#rec-canvas'), color);
      if (_state === 'recording' || _state === 'paused') {
        _rafId = requestAnimationFrame(renderLoop);
      }
    };
    _rafId = requestAnimationFrame(renderLoop);
  });

  pauseBtn.addEventListener('click', togglePause);
  stopBtn.addEventListener('click', stopRecording);
}

async function _submitRecordedAudio(blob, targetFmt, outputFilename) {
  const tool = getActiveTool();
  if (!tool) return;

  const zone  = document.getElementById('drop-zone');
  const color = tool.color || '#38BDF8';
  const earlyFilename = `${outputFilename}.${targetFmt}`;

  removeAudioRecorderPanel();
  showProgress(zone, 10, color, 'Saving recording…', tool.id);

  const fd = new FormData();
  fd.append('file', blob, 'recording.webm');
  fd.append('target_format', targetFmt);
  fd.append('output_filename', outputFilename);

  const clientJobKey = setBgJob({ jobId: null, tool, filename: earlyFilename, progress: 5, state: 'submitting', sse: null });

  let jobId;
  try {
    const res  = await fetch(`${BACKEND}/api/audio/save-recording`, { method: 'POST', body: fd });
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
    showError(zone, `Save failed: ${err.message}`, tool.id);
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
        removeAudioRecorderPanel();
        if (getActiveTool()?.id === 'audio-record') {
          openAudioRecorderStudio();
        }
      };
      setTimeout(() => showDownload(zone, dlName, jobId, color, onReset, tool.id), 200);
      return;
    }

    if (state === 'error') {
      showError(zone, error || 'Failed to save recording.', tool.id);
    }
  };

  sse.onerror = () => {
    sse.close();
    showError(zone, 'Lost connection to backend. Is the server running?', tool.id);
  };
}
