/**
 * tools/audio/waveform_shared.js
 *
 * Shared CapCut-style waveform timeline, ruler, draggable IN/OUT handles,
 * playhead scrubbing, transport controls, and audio decode/peaks loader
 * used by both Audio Trimmer and Beat Lab.
 */

const BACKEND = 'http://127.0.0.1:8765';

export function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function fmtBytes(bytes) {
  if (bytes < 1024)        return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function fmtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem  = s - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10 + 1e-6);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export function parseTime(str) {
  const clean = String(str || '').trim();
  if (!clean) return NaN;
  if (/^\d+(?:\.\d+)?$/.test(clean)) return parseFloat(clean);
  const m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(clean);
  if (!m) return NaN;
  return parseInt(m[1], 10) * 60 + parseFloat(m[2]);
}

export function playIconSvg() {
  return `<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M4 2.8v10.4a.6.6 0 0 0 .92.5l8.4-5.2a.6.6 0 0 0 0-1l-8.4-5.2A.6.6 0 0 0 4 2.8Z"/>
  </svg>`;
}

export function pauseIconSvg() {
  return `<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <rect x="3.5" y="2.8" width="3.2" height="10.4" rx="0.8"/>
    <rect x="9.3" y="2.8" width="3.2" height="10.4" rx="0.8"/>
  </svg>`;
}

export function computePeaksFromBuffer(audioBuffer, numPeaks = 360) {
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

export async function decodeAudioWithFallback(file, audioCtx, { numPeaks = 360 } = {}) {
  const buf = await file.arrayBuffer();
  try {
    const decoded = await audioCtx.decodeAudioData(buf);
    return {
      audioBuffer: decoded,
      duration: decoded.duration,
      peaks: computePeaksFromBuffer(decoded, numPeaks),
    };
  } catch {
    try {
      const previewFd = new FormData();
      previewFd.append('file', file);
      const previewRes = await fetch(`${BACKEND}/api/audio/preview`, {
        method: 'POST',
        body: previewFd,
      });
      if (!previewRes.ok) throw new Error('Could not create audio preview');
      const normalizedBuf = await previewRes.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(normalizedBuf);
      return {
        audioBuffer: decoded,
        duration: decoded.duration,
        peaks: computePeaksFromBuffer(decoded, numPeaks),
      };
    } catch {
      // Fallback to backend FFmpeg peak extraction (e.g. WMA)
    }

    const fd = new FormData();
    fd.append('file', file);
    fd.append('num_peaks', String(numPeaks));
    const res = await fetch(`${BACKEND}/api/audio/peaks`, { method: 'POST', body: fd });
    if (!res.ok) throw new Error('Could not decode audio file');
    const data = await res.json();
    return {
      audioBuffer: null,
      duration: Number(data.duration) || 0,
      peaks: Array.isArray(data.peaks) && data.peaks.length ? data.peaks : new Array(numPeaks).fill(0.15),
    };
  }
}

export function buildWaveformStageHTML(startSec, endSec, {
  showPartsBands = false,
  showTrimHandles = true,
  showPlayheadTime = false,
} = {}) {
  return `
    <div class="trim-stage">
      <div class="trim-ruler" id="trim-ruler"></div>
      <div class="trim-wave-wrap" id="trim-wave-wrap">
        <canvas class="trim-wave-canvas"></canvas>
        ${showPartsBands ? '<div class="trim-parts-bands" id="trim-parts-bands"></div>' : ''}
        ${showTrimHandles ? `
        <div class="trim-mask trim-mask--left"></div>
        <div class="trim-mask trim-mask--right"></div>
        <div class="trim-selection"></div>
        <div class="trim-handle trim-handle--left" data-handle="left" title="Drag to set start time">
          <span class="trim-handle-grip"></span>
          <span class="trim-handle-tip">${fmtTime(startSec)}</span>
        </div>
        <div class="trim-handle trim-handle--right" data-handle="right" title="Drag to set end time">
          <span class="trim-handle-grip"></span>
          <span class="trim-handle-tip">${fmtTime(endSec)}</span>
        </div>` : ''}
        ${showPlayheadTime ? `
        <div class="trim-playhead-hit"
             role="slider"
             tabindex="0"
             aria-label="Playhead position"
             aria-orientation="horizontal"
             aria-valuemin="0"
             aria-valuemax="${Math.max(0, endSec).toFixed(1)}"
             aria-valuenow="${Math.max(0, startSec).toFixed(1)}"
             aria-valuetext="${fmtTime(startSec)}"></div>` : ''}
        <div class="trim-playhead"></div>
        ${showPlayheadTime ? `<span class="trim-playhead-time" aria-live="polite">${fmtTime(startSec)}</span>` : ''}
      </div>
    </div>`;
}

export function buildTransportControlsHTML(startSec, endSec, {
  showAddPart = false,
  showLoop = true,
  showRangeFields = true,
} = {}) {
  return `
    <div class="trim-controls">
      <div class="trim-transport">
        <button type="button" class="trim-play-btn" id="trim-play-btn">
          ${playIconSvg()}<span>Start</span>
        </button>
        ${showLoop ? '<button type="button" class="trim-icon-btn" id="trim-loop-btn" title="Loop selection">Loop</button>' : ''}
        <button type="button" class="trim-icon-btn" id="trim-reset-btn" title="Reset trim handles">
          Reset
        </button>
        ${showAddPart ? '<button type="button" class="trim-add-part-btn" id="trim-add-part-btn" style="display:none">+ Add Part</button>' : ''}
      </div>

      <div class="trim-times">
        ${showRangeFields ? `
          <div class="trim-time-field">
            <span class="trim-time-label">In</span>
            <button type="button" class="trim-nudge-btn" data-nudge="in:-0.1" aria-label="Decrease start">&minus;</button>
            <input type="text" class="trim-time-input" id="trim-in-input" value="${fmtTime(startSec)}" spellcheck="false"/>
            <button type="button" class="trim-nudge-btn" data-nudge="in:0.1" aria-label="Increase start">+</button>
          </div>
          <div class="trim-time-field">
            <span class="trim-time-label">Out</span>
            <button type="button" class="trim-nudge-btn" data-nudge="out:-0.1" aria-label="Decrease end">&minus;</button>
            <input type="text" class="trim-time-input" id="trim-out-input" value="${fmtTime(endSec)}" spellcheck="false"/>
            <button type="button" class="trim-nudge-btn" data-nudge="out:0.1" aria-label="Increase end">+</button>
          </div>` : ''}
        <span class="trim-duration-pill" title="Selected duration">
          Duration: <strong id="trim-sel-dur">${fmtTime(Math.max(0, endSec - startSec))}</strong>
        </span>
      </div>
    </div>`;
}

export function drawWaveform(canvas, peaks, duration, startSec, endSec, color) {
  if (!canvas || !peaks.length) return;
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
  ctx.lineWidth   = Math.max(1, dpr);
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(w, midY);
  ctx.stroke();

  const barStep = w / peaks.length;
  const barW    = Math.max(1.5 * dpr, barStep * 0.62);
  const maxAmp  = h * 0.42;
  const startRatio = duration > 0 ? startSec / duration : 0;
  const endRatio   = duration > 0 ? endSec / duration : 1;

  for (let i = 0; i < peaks.length; i++) {
    const ratio = i / peaks.length;
    const inSel = ratio >= startRatio && ratio <= endRatio;
    const barH  = Math.max(3 * dpr, peaks[i] * maxAmp);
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

export function buildRuler(rulerEl, duration) {
  if (!rulerEl || duration <= 0) return;
  const tickCount = 6;
  let html = '';
  for (let i = 0; i <= tickCount; i++) {
    const ratio = i / tickCount;
    const pct   = ratio * 100;
    const label = fmtTime(ratio * duration);
    const style = i === tickCount
      ? `right:0;border-left:none;border-right:1px solid rgba(255,255,255,0.12);padding-right:4px;`
      : `left:${pct.toFixed(2)}%;`;
    html += `<span class="trim-ruler-tick" style="${style}">${label}</span>`;
  }
  rulerEl.innerHTML = html;
}

/**
 * Attaches shared waveform interaction, handle dragging, playhead scrubbing,
 * transport controls, and Web Audio playback to a mounted panel.
 */
export function createWaveformController(opts) {
  const {
    panel,
    color,
    duration,
    peaks,
    minGap = 0.2,
    onRangeChange,
    onSyncUI,
    onUnavailablePreview,
    isPartsMode = () => false,
    getActivePart = () => null,
    getParts = () => [],
    setActivePartId = () => {},
    onPlaybackButtonsSync = () => {},
    connectSource = null,
    getPlaybackRate = () => 1.0,
    allowPlayheadDrag = true,
  } = opts;

  let _audioCtx      = opts.audioCtx || null;
  let _audioBuffer   = opts.audioBuffer || null;
  let _bufferOffset  = 0; // If buffer is a slice starting at startSec (e.g. Beat Lab processed preview)
  let _startSec      = 0;
  let _endSec        = duration;
  let _playheadSec   = 0;
  let _isPlaying     = false;
  let _isLooping     = false;
  let _sourceNode    = null;
  let _playOriginCtx = 0;
  let _playOriginPos = 0;
  let _rafId         = 0;
  let _playingPartId = null;
  let _pausedPartId  = null;
  let _pausedPartPos = 0;
  let _resizeObserver = null;
  let _playheadTimeVisible = false;

  const waveWrap = panel.querySelector('#trim-wave-wrap');
  buildRuler(panel.querySelector('#trim-ruler'), duration);

  function _syncButtons() {
    const playBtn = panel.querySelector('#trim-play-btn');
    if (playBtn) {
      playBtn.innerHTML = _isPlaying
        ? `${pauseIconSvg()}<span>Pause</span>`
        : `${playIconSvg()}<span>Start</span>`;
    }
    onPlaybackButtonsSync({
      isPlaying: _isPlaying,
      playingPartId: _playingPartId,
      pausedPartId: _pausedPartId,
    });
  }

  function stopPlayback({ keepPausedPart = false } = {}) {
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
    _syncButtons();
  }

  function syncUI(overrideColor) {
    const activePart = getActivePart();
    if (activePart) {
      _startSec = activePart.start;
      _endSec   = activePart.end;
    }

    const partsMode = isPartsMode();
    const startPct  = duration > 0 ? (_startSec / duration) * 100 : 0;
    const endPct    = duration > 0 ? (_endSec / duration) * 100 : 100;
    const playPct   = duration > 0 ? (_playheadSec / duration) * 100 : 0;

    const maskL   = panel.querySelector('.trim-mask--left');
    const maskR   = panel.querySelector('.trim-mask--right');
    const selEl   = panel.querySelector('.trim-selection');
    const handleL = panel.querySelector('.trim-handle--left');
    const handleR = panel.querySelector('.trim-handle--right');
    const playHitEl = panel.querySelector('.trim-playhead-hit');
    const playEl  = panel.querySelector('.trim-playhead');
    const playTimeEl = panel.querySelector('.trim-playhead-time');

    [maskL, maskR, selEl, handleL, handleR].forEach((el) => {
      if (el) el.style.display = partsMode ? 'none' : '';
    });

    if (!partsMode) {
      if (maskL)   maskL.style.width = `${startPct}%`;
      if (maskR)   maskR.style.width = `${Math.max(0, 100 - endPct)}%`;
      if (selEl)   { selEl.style.left = `${startPct}%`; selEl.style.width = `${Math.max(0, endPct - startPct)}%`; }
      if (handleL) {
        handleL.style.left = `${startPct}%`;
        const tip = handleL.querySelector('.trim-handle-tip');
        if (tip) tip.textContent = fmtTime(_startSec);
      }
      if (handleR) {
        handleR.style.left = `${endPct}%`;
        const tip = handleR.querySelector('.trim-handle-tip');
        if (tip) tip.textContent = fmtTime(_endSec);
      }
    }
    if (playHitEl) playHitEl.style.left = `${playPct}%`;
    if (playEl) playEl.style.left = `${playPct}%`;
    if (playTimeEl) {
      playTimeEl.style.left = `${playPct}%`;
      playTimeEl.textContent = fmtTime(_playheadSec);
      playTimeEl.classList.toggle('is-visible', _playheadTimeVisible);
      playTimeEl.classList.toggle('is-edge-start', playPct < 4);
      playTimeEl.classList.toggle('is-edge-end', playPct > 96);
    }
    if (playHitEl) {
      playHitEl.setAttribute('aria-valuenow', _playheadSec.toFixed(1));
      playHitEl.setAttribute('aria-valuetext', fmtTime(_playheadSec));
    }

    const inInput  = panel.querySelector('#trim-in-input');
    const outInput = panel.querySelector('#trim-out-input');
    const durEl    = panel.querySelector('#trim-sel-dur');
    if (inInput  && document.activeElement !== inInput)  inInput.value  = fmtTime(_startSec);
    if (outInput && document.activeElement !== outInput) outInput.value = fmtTime(_endSec);
    if (durEl) durEl.textContent = fmtTime(Math.max(0, _endSec - _startSec));

    if (onSyncUI) onSyncUI();
    drawWaveform(
      panel.querySelector('.trim-wave-canvas'),
      peaks,
      duration,
      _startSec,
      _endSec,
      overrideColor || (activePart ? activePart.color : color),
    );
  }

  function startPlayback(partId = null) {
    if (!_audioBuffer || !_audioCtx) {
      if (onUnavailablePreview) onUnavailablePreview();
      return;
    }

    if (_audioCtx.state === 'suspended') {
      _audioCtx.resume().catch(() => {});
    }

    stopPlayback();
    _isPlaying     = true;
    _playingPartId = partId;
    _pausedPartId  = null;

    if (_playheadSec < _startSec || _playheadSec >= _endSec - 0.05) {
      _playheadSec = _startSec;
    }

    _syncButtons();

    const launchFrom = (offsetSec) => {
      const bufOffset = Math.max(0, offsetSec - _bufferOffset);
      if (bufOffset >= _audioBuffer.duration - 0.02) {
        if (_isLooping) {
          _playheadSec = _startSec;
          launchFrom(_startSec);
        } else {
          _playheadSec = _startSec;
          stopPlayback();
          syncUI();
        }
        return;
      }

      const maxBufDur = Math.max(0.05, _audioBuffer.duration - bufOffset);
      const selDur    = Math.max(0.05, _endSec - offsetSec);
      const dur       = Math.min(selDur, maxBufDur);

      const src = _audioCtx.createBufferSource();
      src.buffer = _audioBuffer;
      if (connectSource) {
        connectSource(_audioCtx, src);
      } else {
        src.connect(_audioCtx.destination);
      }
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
          stopPlayback();
          syncUI();
        }
      };

      src.start(0, bufOffset, dur);
    };

    launchFrom(_playheadSec);

    const tick = () => {
      if (!_isPlaying) return;
      if (dragMode !== 'scrub') {
        const rate = Math.max(0.25, Number(getPlaybackRate()) || 1.0);
        const elapsed = (_audioCtx.currentTime - _playOriginCtx) * rate;
        _playheadSec = Math.max(_startSec, Math.min(_endSec, _playOriginPos + elapsed));
        const playEl = panel.querySelector('.trim-playhead');
        const playHitEl = panel.querySelector('.trim-playhead-hit');
        if (playHitEl && duration > 0) {
          playHitEl.style.left = `${(_playheadSec / duration) * 100}%`;
          playHitEl.setAttribute('aria-valuenow', _playheadSec.toFixed(1));
          playHitEl.setAttribute('aria-valuetext', fmtTime(_playheadSec));
        }
        if (playEl && duration > 0) {
          playEl.style.left = `${(_playheadSec / duration) * 100}%`;
        }
        const playTimeEl = panel.querySelector('.trim-playhead-time');
        if (playTimeEl && duration > 0) {
          playTimeEl.style.left = `${(_playheadSec / duration) * 100}%`;
          playTimeEl.textContent = fmtTime(_playheadSec);
          playTimeEl.classList.toggle('is-edge-start', _playheadSec / duration < 0.04);
          playTimeEl.classList.toggle('is-edge-end', _playheadSec / duration > 0.96);
          playTimeEl.classList.toggle('is-visible', _playheadTimeVisible);
        }
      }
      _rafId = requestAnimationFrame(tick);
    };
    _rafId = requestAnimationFrame(tick);
  }

  // ResizeObserver keeps waveform crisp
  if (window.ResizeObserver && waveWrap) {
    _resizeObserver = new ResizeObserver(() => syncUI());
    _resizeObserver.observe(waveWrap);
  }

  // Drag handles & playhead scrubbing
  let dragMode = null;
  let dragPartId = null;
  const secFromClientX = (clientX) => {
    const rect = waveWrap.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return ratio * duration;
  };

  if (waveWrap) {
    const onPointerMove = (e) => {
      if (!dragMode) return;
      const t = secFromClientX(e.clientX);
      if (dragPartId !== null && isPartsMode()) {
        const part = getParts().find((p) => p.id === dragPartId);
        if (!part) return;
        if (dragMode === 'left') {
          part.start = Math.max(0, Math.min(part.end - minGap, t));
          if (_playheadSec < part.start) _playheadSec = part.start;
        } else if (dragMode === 'right') {
          part.end = Math.min(duration, Math.max(part.start + minGap, t));
          if (_playheadSec > part.end) _playheadSec = part.end;
        }
      } else if (dragMode === 'left') {
        _startSec = Math.max(0, Math.min(_endSec - minGap, t));
        if (_playheadSec < _startSec) _playheadSec = _startSec;
      } else if (dragMode === 'right') {
        _endSec = Math.min(duration, Math.max(_startSec + minGap, t));
        if (_playheadSec > _endSec) _playheadSec = _endSec;
      } else if (dragMode === 'scrub') {
        _playheadSec = Math.max(_startSec, Math.min(_endSec, t));
      }
      syncUI();
    };

    const endDrag = (e) => {
      if (!dragMode) return;
      const wasHandle = dragMode === 'left' || dragMode === 'right';
      panel.querySelectorAll('.trim-handle.is-dragging, .trim-part-handle.is-dragging')
        .forEach((h) => h.classList.remove('is-dragging'));
      if (dragMode === 'scrub' && _isPlaying) {
        startPlayback(_playingPartId);
      }
      dragMode   = null;
      dragPartId = null;
      _playheadTimeVisible = false;
      waveWrap.classList.remove('is-scrubbing', 'is-handle-dragging');
      const playTimeEl = panel.querySelector('.trim-playhead-time');
      if (playTimeEl) playTimeEl.classList.remove('is-visible');
      if (e && e.pointerId !== undefined) {
        try { waveWrap.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      if (wasHandle && onRangeChange) onRangeChange({ startSec: _startSec, endSec: _endSec });
    };

    waveWrap.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const partHandle = e.target.closest('.trim-part-handle');
      const singleHandle = e.target.closest('.trim-handle');
      if (partHandle && isPartsMode()) {
        e.preventDefault();
        dragMode   = partHandle.dataset.handle;
        dragPartId = Number(partHandle.dataset.partId);
        setActivePartId(dragPartId);
        partHandle.classList.add('is-dragging');
        waveWrap.classList.add('is-handle-dragging');
        syncUI();
      } else if (singleHandle && !isPartsMode()) {
        e.preventDefault();
        dragMode   = singleHandle.dataset.handle;
        dragPartId = null;
        singleHandle.classList.add('is-dragging');
        waveWrap.classList.add('is-handle-dragging');
      } else if (allowPlayheadDrag) {
        e.preventDefault();
        dragMode   = 'scrub';
        dragPartId = null;
        _playheadTimeVisible = !!panel.querySelector('.trim-playhead-time');
        waveWrap.classList.add('is-scrubbing');
        const clickSec = secFromClientX(e.clientX);
        if (isPartsMode()) {
          const parts = getParts();
          const active = getActivePart();
          const inActive = active && clickSec >= active.start && clickSec <= active.end;
          if (!inActive && parts.length) {
            const hit = [...parts].reverse().find((p) => clickSec >= p.start && clickSec <= p.end);
            if (hit) {
              setActivePartId(hit.id);
              _startSec = hit.start;
              _endSec   = hit.end;
            }
          }
        }
        _playheadSec = Math.max(_startSec, Math.min(_endSec, clickSec));
        syncUI();
      } else if (isPartsMode()) {
        const clickSec = secFromClientX(e.clientX);
        const parts = getParts();
        const active = getActivePart();
        const inActive = active && clickSec >= active.start && clickSec <= active.end;
        if (!inActive && parts.length) {
          const hit = [...parts].reverse().find((p) => clickSec >= p.start && clickSec <= p.end);
          if (hit) {
            setActivePartId(hit.id);
            _startSec = hit.start;
            _endSec   = hit.end;
            _playheadSec = hit.start;
            if (_isPlaying) startPlayback(_playingPartId);
            else syncUI();
          }
        }
        return;
      } else {
        return;
      }
      try { waveWrap.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
    });

    const playHitEl = panel.querySelector('.trim-playhead-hit');
    if (playHitEl && allowPlayheadDrag) {
      playHitEl.addEventListener('keydown', (e) => {
        const keyStep = e.shiftKey ? 1 : 0.1;
        let next = _playheadSec;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next -= keyStep;
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next += keyStep;
        else if (e.key === 'Home') next = _startSec;
        else if (e.key === 'End') next = _endSec;
        else return;

        e.preventDefault();
        _playheadTimeVisible = true;
        _playheadSec = Math.max(_startSec, Math.min(_endSec, next));
        if (_isPlaying) startPlayback(_playingPartId);
        else syncUI();
      });
      playHitEl.addEventListener('blur', () => {
        if (!dragMode) {
          _playheadTimeVisible = false;
          const playTimeEl = panel.querySelector('.trim-playhead-time');
          if (playTimeEl) playTimeEl.classList.remove('is-visible');
        }
      });
    }
  }

  // Transport buttons
  const playBtn = panel.querySelector('#trim-play-btn');
  if (playBtn) {
    playBtn.addEventListener('click', () => {
      if (_isPlaying) stopPlayback();
      else startPlayback(null);
    });
  }

  const loopBtn = panel.querySelector('#trim-loop-btn');
  if (loopBtn) {
    loopBtn.addEventListener('click', () => {
      _isLooping = !_isLooping;
      loopBtn.classList.toggle('is-active', _isLooping);
    });
  }

  const resetBtn = panel.querySelector('#trim-reset-btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      stopPlayback();
      const activePart = getActivePart();
      if (activePart) {
        activePart.start = 0;
        activePart.end   = duration;
      }
      _startSec    = 0;
      _endSec      = duration;
      _playheadSec = 0;
      syncUI();
      if (onRangeChange) onRangeChange({ startSec: _startSec, endSec: _endSec });
    });
  }

  // Nudge & manual timecode inputs
  panel.querySelectorAll('.trim-nudge-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [which, deltaStr] = btn.dataset.nudge.split(':');
      const delta = parseFloat(deltaStr);
      const activePart = getActivePart();
      if (which === 'in') {
        const next = Math.max(0, Math.min(_endSec - minGap, _startSec + delta));
        if (activePart) activePart.start = next;
        _startSec = next;
        if (_playheadSec < _startSec) _playheadSec = _startSec;
      } else {
        const next = Math.min(duration, Math.max(_startSec + minGap, _endSec + delta));
        if (activePart) activePart.end = next;
        _endSec = next;
        if (_playheadSec > _endSec) _playheadSec = _endSec;
      }
      syncUI();
      if (onRangeChange) onRangeChange({ startSec: _startSec, endSec: _endSec });
    });
  });

  const inInput  = panel.querySelector('#trim-in-input');
  const outInput = panel.querySelector('#trim-out-input');
  if (inInput) {
    inInput.addEventListener('change', () => {
      const val = parseTime(inInput.value);
      if (!Number.isNaN(val)) {
        const next = Math.max(0, Math.min(_endSec - minGap, val));
        const activePart = getActivePart();
        if (activePart) activePart.start = next;
        _startSec = next;
        if (_playheadSec < _startSec) _playheadSec = _startSec;
      }
      syncUI();
      if (onRangeChange) onRangeChange({ startSec: _startSec, endSec: _endSec });
    });
  }
  if (outInput) {
    outInput.addEventListener('change', () => {
      const val = parseTime(outInput.value);
      if (!Number.isNaN(val)) {
        const next = Math.min(duration, Math.max(_startSec + minGap, val));
        const activePart = getActivePart();
        if (activePart) activePart.end = next;
        _endSec = next;
        if (_playheadSec > _endSec) _playheadSec = _endSec;
      }
      syncUI();
      if (onRangeChange) onRangeChange({ startSec: _startSec, endSec: _endSec });
    });
  }

  syncUI();

  return {
    syncUI,
    startPlayback,
    stopPlayback,
    setAudioCtx(ctx) { _audioCtx = ctx; },
    setBuffer(buf, bufferOffsetSec = 0) {
      const wasPlaying = _isPlaying;
      const prevPlayhead = _playheadSec;
      if (wasPlaying) stopPlayback();
      _audioBuffer  = buf;
      _bufferOffset = bufferOffsetSec;
      _playheadSec  = Math.max(_startSec, Math.min(_endSec, prevPlayhead));
      if (wasPlaying && buf) startPlayback(null);
    },
    getRange() {
      return {
        startSec: _startSec,
        endSec: _endSec,
        playheadSec: _playheadSec,
        isPlaying: _isPlaying,
        isLooping: _isLooping,
      };
    },
    setRange(start, end, playhead) {
      _startSec = start;
      _endSec   = end;
      if (typeof playhead === 'number') _playheadSec = playhead;
      syncUI();
    },
    setPausedPart(partId, pos) {
      _pausedPartId  = partId;
      _pausedPartPos = pos;
      _syncButtons();
    },
    getPausedPart() {
      return { pausedPartId: _pausedPartId, pausedPartPos: _pausedPartPos };
    },
    destroy() {
      stopPlayback();
      if (_resizeObserver) {
        _resizeObserver.disconnect();
        _resizeObserver = null;
      }
    },
  };
}
