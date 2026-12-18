/**
 * tools/audio/beat_lab.js
 *
 * Beat Lab — Offline FFmpeg DJ & Audio Effects Studio for ToolCEO.
 * Reuses the exact shared waveform & transport component from waveform_shared.js.
 */

import { getActiveTool, setBgJob, getBgJob, syncBgJobBar, clearBgJob } from '../../scripts/toolstate.js';
import { pushNotification } from '../../scripts/notificationStore.js';
import { buildAudioThumbSvg, getAudioFormatMeta } from '../../scripts/audio.js';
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

const DEFAULT_STATE = () => ({
  speed: 1.0,
  pitch: 0.0,
  targetBpm: 120,
  reverbSize: 45,
  reverbDecay: 45,
  reverbWet: 0,
  reverbDamping: 30,
  subBass: 0,
  bass: 0,
  lowMid: 0,
  mid: 0,
  highMid: 0,
  treble: 0,
  stereoWidth: 0,
  pan8d: 0,
  chorusDepth: 0,
  lofi: 0,
  tremolo: 0,
  phaser: 0,
  flanger: 0,
  volume: 0,
  limiter: true,
  fadeIn: 0,
  fadeOut: 0,
  bypass: {
    time: false,
    reverb: false,
    eq: false,
    space: false,
    vibe: false,
    output: false,
  },
});

const PRESETS = {
  'Custom': {
    // Custom preset loads from localStorage, starts with defaults if not saved
  },
  'Slowed + Reverb': {
    speed: 0.84, pitch: -2.0, targetBpm: 101,
    reverbSize: 78, reverbDecay: 72, reverbWet: 52, reverbDamping: 40,
    bass: 2.5, subBass: 2.0, stereoWidth: 25,
  },
  'Nightcore': {
    speed: 1.25, pitch: 3.5, targetBpm: 150,
    treble: 2.5, highMid: 1.5, stereoWidth: 20,
  },
  'Bass Boost': {
    subBass: 6.5, bass: 7.5, lowMid: 1.5, treble: 1.0, limiter: true,
  },
  '8D': {
    pan8d: 68, stereoWidth: 55, reverbSize: 64, reverbDecay: 55, reverbWet: 34,
  },
  'Lo-Fi': {
    speed: 0.94, pitch: -0.5, targetBpm: 113,
    lofi: 58, tremolo: 18, reverbSize: 48, reverbWet: 28,
  },
  'Club': {
    subBass: 4.0, bass: 4.5, highMid: 2.0, treble: 3.0,
    stereoWidth: 42, chorusDepth: 22, reverbSize: 52, reverbWet: 20,
  },
  'Hall': {
    reverbSize: 90, reverbDecay: 82, reverbWet: 62, reverbDamping: 25,
    stereoWidth: 48,
  },
  'Vocal Boost': {
    subBass: -3.0, bass: -1.5, mid: 4.5, highMid: 5.0, treble: 2.5,
    reverbSize: 35, reverbWet: 14,
  },
};

const MODULES = [
  {
    id: 'time',
    title: 'Time',
    knobs: [
      { key: 'speed', label: 'Speed', min: 0.5, max: 2.0, step: 0.01, def: 1.0, fmt: (v) => `${v.toFixed(2)}x` },
      { key: 'pitch', label: 'Pitch', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} st` },
      { key: 'targetBpm', label: 'Target BPM', min: 60, max: 200, step: 1, def: 120, fmt: (v) => `${Math.round(v)} BPM` },
    ],
  },
  {
    id: 'reverb',
    title: 'Reverb',
    knobs: [
      { key: 'reverbSize', label: 'Size', min: 0, max: 100, step: 1, def: 45, fmt: (v) => `${Math.round(v)}%` },
      { key: 'reverbDecay', label: 'Decay', min: 0, max: 100, step: 1, def: 45, fmt: (v) => `${Math.round(v)}%` },
      { key: 'reverbWet', label: 'Wet / Dry', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` },
      { key: 'reverbDamping', label: 'Damping', min: 0, max: 100, step: 1, def: 30, fmt: (v) => `${Math.round(v)}%` },
    ],
  },
  {
    id: 'eq',
    title: 'EQ',
    knobs: [
      { key: 'subBass', label: 'Sub-bass', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB` },
      { key: 'bass', label: 'Bass', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB` },
      { key: 'lowMid', label: 'Low-Mid', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB` },
      { key: 'mid', label: 'Mid', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB` },
      { key: 'highMid', label: 'High-Mid', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB` },
      { key: 'treble', label: 'Treble', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB` },
    ],
  },
  {
    id: 'space',
    title: 'Space',
    knobs: [
      { key: 'stereoWidth', label: 'Stereo Width', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` },
      { key: 'pan8d', label: '8D Pan Speed', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` },
      { key: 'chorusDepth', label: 'Chorus Depth', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` },
    ],
  },
  {
    id: 'vibe',
    title: 'Vibe',
    knobs: [
      { key: 'lofi', label: 'Lo-Fi', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` },
      { key: 'tremolo', label: 'Tremolo', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` },
      { key: 'phaser', label: 'Phaser', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` },
      { key: 'flanger', label: 'Flanger', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` },
    ],
  },
  {
    id: 'output',
    title: 'Output',
    hasLimiter: true,
    knobs: [
      { key: 'volume', label: 'Volume', min: -18, max: 12, step: 0.5, def: 0, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB` },
      { key: 'fadeIn', label: 'Fade In', min: 0, max: 10, step: 0.1, def: 0, fmt: (v) => `${v.toFixed(1)}s` },
      { key: 'fadeOut', label: 'Fade Out', min: 0, max: 10, step: 0.1, def: 0, fmt: (v) => `${v.toFixed(1)}s` },
    ],
  },
];

let _blFile         = null;
let _blBaseName     = '';
let _blExt          = 'mp3';
let _audioCtx       = null;
let _origBuffer     = null;
let _peaks          = [];
let _duration       = 0;
let _waveCtrl       = null;
let _state          = DEFAULT_STATE();
let _abMode         = 'processed'; // 'original' | 'processed'
let _activePreset   = null;
let _guidedSlowAmt  = 0; // 0..100
let _activeSource   = null;
let _dsp            = null;
let _lastIrKey      = '';

// Custom preset persistence
const CUSTOM_PRESET_KEY = 'beatlab_custom_preset';

function _loadCustomPreset() {
  try {
    const stored = localStorage.getItem(CUSTOM_PRESET_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      return {
        ...DEFAULT_STATE(),
        ...parsed,
        bypass: { ...DEFAULT_STATE().bypass, ...(parsed.bypass || {}) },
      };
    }
  } catch (err) {
    console.warn('Failed to load Custom preset:', err);
  }
  return DEFAULT_STATE();
}

function _saveCustomPreset(state) {
  try {
    localStorage.setItem(CUSTOM_PRESET_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Failed to save Custom preset:', err);
  }
}

function _validAudioFile(file) {
  const name = (file?.name || '').toLowerCase();
  return SUPPORTED_EXTS.some((ext) => name.endsWith(ext));
}

function _chainAtempoJS(factor) {
  const parts = [];
  let f = Math.max(0.125, Math.min(8.0, Number(factor)));
  while (f > 2.0 + 1e-4) {
    parts.push('atempo=2.0');
    f /= 2.0;
  }
  while (f < 0.5 - 1e-4) {
    parts.push('atempo=0.5');
    f /= 0.5;
  }
  if (Math.abs(f - 1.0) > 1e-3) {
    parts.push(`atempo=${f.toFixed(4)}`);
  }
  return parts;
}

/**
 * Mirrors backend/tools/audio/engine.py build_beat_lab_filter() so the
 * live Filter chain readout matches the exact FFmpeg -af command.
 */
function _buildFilterChainString(s, sampleRate = 44100, clipDur = _duration) {
  const filters = [];
  const bypass = s.bypass || {};

  if (!bypass.time) {
    const speed = Math.max(0.5, Math.min(2.0, Number(s.speed)));
    const pitch = Math.max(-12, Math.min(12, Number(s.pitch)));
    const pf = Math.pow(2, pitch / 12);
    if (Math.abs(pitch) > 1e-2) {
      filters.push(`asetrate=${Math.trunc(sampleRate * pf)}`);
      filters.push(`aresample=${sampleRate}`);
    }
    const tf = speed / pf;
    if (Math.abs(tf - 1.0) > 1e-3) {
      filters.push(..._chainAtempoJS(tf));
    }
  }

  let bassBoosted = false;
  if (!bypass.eq) {
    if (s.subBass > 0.5 || s.bass > 0.5) bassBoosted = true;
    if (Math.abs(s.subBass) > 0.05) filters.push(`equalizer=f=45:t=q:w=1.0:g=${s.subBass.toFixed(1)}`);
    if (Math.abs(s.bass) > 0.05) filters.push(`bass=g=${s.bass.toFixed(1)}:f=100:w=0.6`);
    if (Math.abs(s.lowMid) > 0.05) filters.push(`equalizer=f=300:t=q:w=1.2:g=${s.lowMid.toFixed(1)}`);
    if (Math.abs(s.mid) > 0.05) filters.push(`equalizer=f=1000:t=q:w=1.2:g=${s.mid.toFixed(1)}`);
    if (Math.abs(s.highMid) > 0.05) filters.push(`equalizer=f=3500:t=q:w=1.2:g=${s.highMid.toFixed(1)}`);
    if (Math.abs(s.treble) > 0.05) filters.push(`treble=g=${s.treble.toFixed(1)}:f=9000:w=0.6`);
  }

  if (!bypass.reverb && s.reverbWet > 0.5) {
    const scale = 0.45 + (s.reverbSize / 100) * 1.35;
    const d1 = Math.round(43 * scale);
    const d2 = Math.round(89 * scale);
    const d3 = Math.round(147 * scale);
    const damp = 1.0 - (s.reverbDamping / 100) * 0.35;
    const dec = (0.18 + (s.reverbDecay / 100) * 0.52) * damp;
    const c1 = Math.max(0.05, Math.min(0.85, dec));
    const c2 = Math.max(0.04, Math.min(0.80, dec * 0.78));
    const c3 = Math.max(0.03, Math.min(0.75, dec * 0.56));
    const inG = Math.max(0.45, 1.0 - (s.reverbWet / 100) * 0.4);
    const outG = 0.65 + (s.reverbWet / 100) * 0.30;
    filters.push(`aecho=${inG.toFixed(2)}:${outG.toFixed(2)}:${d1}|${d2}|${d3}:${c1.toFixed(2)}|${c2.toFixed(2)}|${c3.toFixed(2)}`);
  }

  if (!bypass.space) {
    if (s.stereoWidth > 0.5) filters.push(`extrastereo=m=${(1 + (s.stereoWidth / 100) * 1.8).toFixed(2)}`);
    if (s.pan8d > 0.5) filters.push(`apulsator=hz=${(0.08 + (s.pan8d / 100) * 0.72).toFixed(2)}:amount=0.85`);
    if (s.chorusDepth > 0.5) {
      const d = 0.2 + (s.chorusDepth / 100) * 1.8;
      filters.push(`chorus=0.5:0.9:50|60|40:0.4|0.32|0.3:0.25|0.4|0.3:${d.toFixed(2)}|${(d * 1.15).toFixed(2)}|${(d * 0.65).toFixed(2)}`);
    }
  }

  if (!bypass.vibe) {
    if (s.lofi > 0.5) {
      filters.push(`highpass=f=${Math.round(110 + s.lofi * 2.4)}`);
      filters.push(`lowpass=f=${Math.round(14000 - s.lofi * 100)}`);
    }
    if (s.tremolo > 0.5) {
      filters.push(`tremolo=f=${(2.5 + (s.tremolo / 100) * 8.5).toFixed(2)}:d=${(0.15 + (s.tremolo / 100) * 0.75).toFixed(2)}`);
    }
    if (s.phaser > 0.5) {
      filters.push(`aphaser=in_gain=0.4:out_gain=0.74:delay=3.0:decay=0.4:speed=${(0.3 + (s.phaser / 100) * 1.5).toFixed(2)}:type=t`);
    }
    if (s.flanger > 0.5) {
      filters.push(`flanger=delay=0:depth=${(1.0 + (s.flanger / 100) * 8.0).toFixed(2)}:regen=0:width=71:speed=${(0.2 + (s.flanger / 100) * 1.6).toFixed(2)}`);
    }
  }

  let limiterOn = false;
  if (!bypass.output) {
    limiterOn = !!s.limiter;
    if (Math.abs(s.volume) > 0.05) filters.push(`volume=${s.volume.toFixed(1)}dB`);
    if (s.fadeIn > 0.05) filters.push(`afade=t=in:st=0:d=${s.fadeIn.toFixed(2)}`);
    if (s.fadeOut > 0.05 && clipDur > s.fadeOut + 0.05) {
      filters.push(`afade=t=out:st=${Math.max(0, clipDur - s.fadeOut).toFixed(2)}:d=${s.fadeOut.toFixed(2)}`);
    }
  }

  if (limiterOn || bassBoosted) {
    filters.push('alimiter=limit=0.95:attack=5:release=50');
  }

  return filters.join(',') || '(bypassed / dry passthrough)';
}

function _restoreExploreCards() {
  const explore = document.getElementById('explore-section');
  if (explore) explore.classList.remove('is-beatlab-active');
}

function _destroyDspChain() {
  if (!_dsp) return;
  try { _dsp.tremoloLfo?.stop(); } catch { /* ignore */ }
  try { _dsp.panLfo?.stop(); } catch { /* ignore */ }
  try { _dsp.chorusLfo?.stop(); } catch { /* ignore */ }
  try { _dsp.flangerLfo?.stop(); } catch { /* ignore */ }
  try { _dsp.phaserLfo?.stop(); } catch { /* ignore */ }
  _dsp = null;
  _lastIrKey = '';
}

function _buildImpulseResponse(ctx, sizePct, decayPct, dampingPct) {
  const sec = 0.25 + (sizePct / 100) * 2.2 + (decayPct / 100) * 1.5;
  const len = Math.max(1024, Math.floor(ctx.sampleRate * Math.min(4.0, sec)));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  const exp = 1.6 + (1 - decayPct / 100) * 2.8;
  const damp = 1 - (dampingPct / 100) * 0.65;

  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, exp);
      const white = (Math.random() * 2 - 1) * env;
      lp = lp + damp * (white - lp);
      data[i] = lp;
    }
  }
  return buf;
}

function _ensureDspChain(ctx, { manageGlobal = true } = {}) {
  if (manageGlobal && _dsp && _dsp.ctx === ctx) return _dsp;
  if (manageGlobal) _destroyDspChain();

  const input     = ctx.createGain();
  const dryDirect = ctx.createGain();
  const fxInput   = ctx.createGain();

  // EQ (6 bands)
  const eqSub     = ctx.createBiquadFilter(); eqSub.type = 'lowshelf';  eqSub.frequency.value = 45;
  const eqBass    = ctx.createBiquadFilter(); eqBass.type = 'lowshelf'; eqBass.frequency.value = 100;
  const eqLowMid  = ctx.createBiquadFilter(); eqLowMid.type = 'peaking'; eqLowMid.frequency.value = 300; eqLowMid.Q.value = 1.2;
  const eqMid     = ctx.createBiquadFilter(); eqMid.type = 'peaking';    eqMid.frequency.value = 1000; eqMid.Q.value = 1.2;
  const eqHighMid = ctx.createBiquadFilter(); eqHighMid.type = 'peaking'; eqHighMid.frequency.value = 3500; eqHighMid.Q.value = 1.2;
  const eqTreble  = ctx.createBiquadFilter(); eqTreble.type = 'highshelf'; eqTreble.frequency.value = 9000;

  // Vibe: Lo-Fi filters + Phaser + Flanger + Tremolo
  const lofiHp = ctx.createBiquadFilter(); lofiHp.type = 'highpass'; lofiHp.frequency.value = 20;
  const lofiLp = ctx.createBiquadFilter(); lofiLp.type = 'lowpass';  lofiLp.frequency.value = 20000;

  const phaser = ctx.createBiquadFilter(); phaser.type = 'allpass'; phaser.frequency.value = 1000;
  const phaserLfo = ctx.createOscillator(); phaserLfo.frequency.value = 0.6;
  const phaserDepth = ctx.createGain(); phaserDepth.gain.value = 0;
  phaserLfo.connect(phaserDepth); phaserDepth.connect(phaser.frequency);
  phaserLfo.start();

  const flangerDry = ctx.createGain();
  const flangerWet = ctx.createGain();
  const flangerDelay = ctx.createDelay(0.05); flangerDelay.delayTime.value = 0.005;
  const flangerLfo = ctx.createOscillator(); flangerLfo.frequency.value = 0.5;
  const flangerDepth = ctx.createGain(); flangerDepth.gain.value = 0;
  flangerLfo.connect(flangerDepth); flangerDepth.connect(flangerDelay.delayTime);
  flangerLfo.start();

  const tremoloGain = ctx.createGain(); tremoloGain.gain.value = 1;
  const tremoloLfo = ctx.createOscillator(); tremoloLfo.frequency.value = 4;
  const tremoloDepth = ctx.createGain(); tremoloDepth.gain.value = 0;
  tremoloLfo.connect(tremoloDepth); tremoloDepth.connect(tremoloGain.gain);
  tremoloLfo.start();

  // Space: Chorus + 8D Pan
  const chorusDry = ctx.createGain();
  const chorusWet = ctx.createGain();
  const chorusDelay = ctx.createDelay(0.08); chorusDelay.delayTime.value = 0.025;
  const chorusLfo = ctx.createOscillator(); chorusLfo.frequency.value = 1.2;
  const chorusDepth = ctx.createGain(); chorusDepth.gain.value = 0;
  chorusLfo.connect(chorusDepth); chorusDepth.connect(chorusDelay.delayTime);
  chorusLfo.start();

  const panner8d = ctx.createStereoPanner();
  const panLfo = ctx.createOscillator(); panLfo.frequency.value = 0.25;
  const panDepth = ctx.createGain(); panDepth.gain.value = 0;
  panLfo.connect(panDepth); panDepth.connect(panner8d.pan);
  panLfo.start();

  // Reverb
  const reverbDry = ctx.createGain();
  const reverbWet = ctx.createGain();
  const convolver = ctx.createConvolver();

  // Output: Volume + Limiter
  const outGain = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 3;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.005;
  limiter.release.value = 0.05;

  // Routing
  input.connect(dryDirect);
  dryDirect.connect(ctx.destination);

  input.connect(fxInput);
  fxInput.connect(eqSub);
  eqSub.connect(eqBass);
  eqBass.connect(eqLowMid);
  eqLowMid.connect(eqMid);
  eqMid.connect(eqHighMid);
  eqHighMid.connect(eqTreble);
  eqTreble.connect(lofiHp);
  lofiHp.connect(lofiLp);
  lofiLp.connect(phaser);

  phaser.connect(flangerDry);
  phaser.connect(flangerDelay);
  flangerDelay.connect(flangerWet);

  const postFlanger = ctx.createGain();
  flangerDry.connect(postFlanger);
  flangerWet.connect(postFlanger);
  postFlanger.connect(tremoloGain);

  tremoloGain.connect(chorusDry);
  tremoloGain.connect(chorusDelay);
  chorusDelay.connect(chorusWet);

  const postChorus = ctx.createGain();
  chorusDry.connect(postChorus);
  chorusWet.connect(postChorus);
  postChorus.connect(panner8d);

  panner8d.connect(reverbDry);
  panner8d.connect(convolver);
  convolver.connect(reverbWet);

  reverbDry.connect(outGain);
  reverbWet.connect(outGain);
  outGain.connect(limiter);
  limiter.connect(ctx.destination);

  const chain = {
    ctx, input, dryDirect, fxInput,
    eqSub, eqBass, eqLowMid, eqMid, eqHighMid, eqTreble,
    lofiHp, lofiLp, phaserLfo, phaserDepth,
    flangerDry, flangerWet, flangerLfo, flangerDepth,
    tremoloGain, tremoloLfo, tremoloDepth,
    chorusDry, chorusWet, chorusLfo, chorusDepth,
    panner8d, panLfo, panDepth,
    reverbDry, reverbWet, convolver,
    outGain, limiter,
  };
  if (manageGlobal) _dsp = chain;
  return chain;
}

function _applyDspParams(ctx, d, state, abMode, activeSource, irKeyRef, updatePlatter = false) {
  const now = ctx.currentTime;
  const t = 0.02;
  const isProc = abMode === 'processed';
  const byp = state.bypass || {};

  d.dryDirect.gain.setTargetAtTime(isProc ? 0 : 1, now, t);
  d.fxInput.gain.setTargetAtTime(isProc ? 1 : 0, now, t);

  // Live playbackRate & pitch detune on currently playing source
  if (activeSource) {
    const useTime = isProc && !byp.time;
    const speed = useTime ? Math.max(0.5, Math.min(2.0, Number(state.speed) || 1.0)) : 1.0;
    const pitch = useTime ? Math.max(-12, Math.min(12, Number(state.pitch) || 0)) : 0;
    activeSource.playbackRate.setTargetAtTime(speed, now, t);
    if (activeSource.detune) {
      activeSource.detune.setTargetAtTime(pitch * 100, now, t);
    }
    if (updatePlatter) {
      const platter = document.getElementById('bl-disc-platter');
      if (platter) platter.style.animationDuration = `${(11 / speed).toFixed(2)}s`;
    }
  }

  // EQ
  const useEq = isProc && !byp.eq;
  d.eqSub.gain.setTargetAtTime(useEq ? state.subBass : 0, now, t);
  d.eqBass.gain.setTargetAtTime(useEq ? state.bass : 0, now, t);
  d.eqLowMid.gain.setTargetAtTime(useEq ? state.lowMid : 0, now, t);
  d.eqMid.gain.setTargetAtTime(useEq ? state.mid : 0, now, t);
  d.eqHighMid.gain.setTargetAtTime(useEq ? state.highMid : 0, now, t);
  d.eqTreble.gain.setTargetAtTime(useEq ? state.treble : 0, now, t);

  // Vibe
  const useVibe = isProc && !byp.vibe;
  const lofi = useVibe ? state.lofi : 0;
  d.lofiHp.frequency.setTargetAtTime(lofi > 0.5 ? 110 + lofi * 2.4 : 20, now, t);
  d.lofiLp.frequency.setTargetAtTime(lofi > 0.5 ? Math.max(900, 14000 - lofi * 100) : 20000, now, t);

  const ph = useVibe ? state.phaser : 0;
  d.phaserLfo.frequency.setTargetAtTime(0.3 + (ph / 100) * 1.5, now, t);
  d.phaserDepth.gain.setTargetAtTime(ph > 0.5 ? (ph / 100) * 900 : 0, now, t);

  const fl = useVibe ? state.flanger : 0;
  d.flangerWet.gain.setTargetAtTime(fl > 0.5 ? (fl / 100) * 0.55 : 0, now, t);
  d.flangerLfo.frequency.setTargetAtTime(0.2 + (fl / 100) * 1.6, now, t);
  d.flangerDepth.gain.setTargetAtTime(fl > 0.5 ? (fl / 100) * 0.004 : 0, now, t);

  const tr = useVibe ? state.tremolo : 0;
  d.tremoloLfo.frequency.setTargetAtTime(2.5 + (tr / 100) * 8.5, now, t);
  d.tremoloDepth.gain.setTargetAtTime(tr > 0.5 ? (tr / 100) * 0.45 : 0, now, t);

  // Space
  const useSpace = isProc && !byp.space;
  const ch = useSpace ? state.chorusDepth : 0;
  d.chorusWet.gain.setTargetAtTime(ch > 0.5 ? (ch / 100) * 0.5 : 0, now, t);
  d.chorusDepth.gain.setTargetAtTime(ch > 0.5 ? (ch / 100) * 0.008 : 0, now, t);

  const p8d = useSpace ? state.pan8d : 0;
  d.panLfo.frequency.setTargetAtTime(0.08 + (p8d / 100) * 0.72, now, t);
  d.panDepth.gain.setTargetAtTime(p8d > 0.5 ? Math.min(0.95, 0.25 + (p8d / 100) * 0.7) : 0, now, t);

  // Reverb
  const useRev = isProc && !byp.reverb;
  const wet = useRev ? (state.reverbWet / 100) : 0;
  const irKey = `${Math.round(state.reverbSize)}:${Math.round(state.reverbDecay)}:${Math.round(state.reverbDamping)}`;
  if (wet > 0.005 && irKey !== irKeyRef.key) {
    irKeyRef.key = irKey;
    d.convolver.buffer = _buildImpulseResponse(ctx, state.reverbSize, state.reverbDecay, state.reverbDamping);
  }
  d.reverbDry.gain.setTargetAtTime(1 - wet * 0.35, now, t);
  d.reverbWet.gain.setTargetAtTime(wet * 0.9, now, t);

  // Output
  const useOut = isProc && !byp.output;
  const volDb = useOut ? state.volume : 0;
  d.outGain.gain.setTargetAtTime(Math.pow(10, volDb / 20), now, t);
  const limOn = (useOut && state.limiter) || (useEq && (state.bass > 0.5 || state.subBass > 0.5));
  d.limiter.ratio.setTargetAtTime(limOn ? 12 : 1, now, t);
}

function _updateDspParams() {
  if (!_audioCtx) return;
  const d = _ensureDspChain(_audioCtx);
  const irRef = { key: _lastIrKey };
  _applyDspParams(_audioCtx, d, _state, _abMode, _activeSource, irRef, true);
  _lastIrKey = irRef.key;
}

/** Encode an AudioBuffer to a WAV File in non-blocking chunks so the UI never freezes. */
async function _audioBufferToWavFile(buffer, filename, { onProgress, isCancelled } = {}) {
  const channels = Math.max(1, Math.min(2, buffer.numberOfChannels || 1));
  const frames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = channels * bytesPerSample;
  const dataSize = frames * blockAlign;
  const view = new DataView(new ArrayBuffer(44 + dataSize));
  const writeAscii = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  const channelData = [];
  for (let ch = 0; ch < channels; ch++) {
    channelData.push(buffer.getChannelData(ch));
  }

  const CHUNK_FRAMES = 65536;
  let offset = 44;
  for (let start = 0; start < frames; start += CHUNK_FRAMES) {
    if (isCancelled?.()) return null;
    const end = Math.min(frames, start + CHUNK_FRAMES);
    for (let frame = start; frame < end; frame++) {
      for (let channel = 0; channel < channels; channel++) {
        const sample = Math.max(-1, Math.min(1, channelData[channel][frame] || 0));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      }
    }
    onProgress?.(end / frames);
    if (end < frames) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  if (isCancelled?.()) return null;
  return new File([view.buffer], filename, { type: 'audio/wav' });
}

async function _renderProcessedWav(snapshot, startSec, endSec, { onProgress, isCancelled } = {}) {
  const { origBuffer, sampleRate, state, baseName, liveIr } = snapshot;
  if (!origBuffer) throw new Error('The source audio is no longer available.');

  const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineContext) throw new Error('Offline audio rendering is not supported by this device.');

  const start = Math.max(0, Number(startSec) || 0);
  const sourceDuration = Math.max(0.05, Math.min(
    origBuffer.duration - start,
    (Number(endSec) || origBuffer.duration) - start,
  ));
  const byp = state.bypass || {};
  const useTime = !byp.time;
  const speed = useTime ? Math.max(0.5, Math.min(2.0, Number(state.speed) || 1.0)) : 1.0;
  const pitch = useTime ? Math.max(-12, Math.min(12, Number(state.pitch) || 0)) : 0;
  const pitchFactor = Math.pow(2, pitch / 12);
  const effectiveRate = Math.max(0.125, speed * pitchFactor);
  const wet = !byp.reverb ? Math.max(0, Math.min(100, Number(state.reverbWet) || 0)) : 0;
  const reverbTail = wet > 0.005
    ? Math.min(4.0, 0.25 + (Number(state.reverbSize) / 100) * 2.2 + (Number(state.reverbDecay) / 100) * 1.5)
    : 0;
  const renderDuration = sourceDuration / effectiveRate + reverbTail;
  const targetRate = sampleRate || origBuffer.sampleRate || 44100;
  const frameCount = Math.max(1, Math.ceil(renderDuration * targetRate));
  const offlineCtx = new OfflineContext(2, frameCount, targetRate);

  const dsp = _ensureDspChain(offlineCtx, { manageGlobal: false });
  const source = offlineCtx.createBufferSource();
  source.buffer = origBuffer;
  source.connect(dsp.input);

  const irKey = `${Math.round(state.reverbSize)}:${Math.round(state.reverbDecay)}:${Math.round(state.reverbDamping)}`;
  const irRef = { key: '' };
  if (wet > 0.005 && liveIr) {
    const offlineIr = offlineCtx.createBuffer(liveIr.numberOfChannels, liveIr.length, liveIr.sampleRate);
    for (let channel = 0; channel < liveIr.numberOfChannels; channel++) {
      offlineIr.copyToChannel(liveIr.getChannelData(channel), channel);
    }
    dsp.convolver.buffer = offlineIr;
    irRef.key = irKey;
  }

  _applyDspParams(offlineCtx, dsp, state, 'processed', source, irRef, false);
  source.start(0, start, sourceDuration);

  const rendered = await offlineCtx.startRendering();
  if (isCancelled?.()) return null;

  return _audioBufferToWavFile(rendered, `${baseName || 'beatlab'}_processed.wav`, {
    onProgress,
    isCancelled,
  });
}

function _getEffectivePlaybackSpeed() {
  if (_abMode !== 'processed' || _state.bypass?.time) return 1.0;
  return Math.max(0.5, Math.min(2.0, Number(_state.speed) || 1.0));
}

function _syncDurationLabels(panel) {
  const speed = _getEffectivePlaybackSpeed();
  const sourceDuration = _duration / speed;
  const sourceDurationEl = panel.querySelector('#bl-duration-label');
  if (sourceDurationEl) sourceDurationEl.textContent = fmtTime(sourceDuration);

  const range = _waveCtrl ? _waveCtrl.getRange() : { startSec: 0, endSec: _duration };
  const selectedDurationEl = panel.querySelector('#trim-sel-dur');
  if (selectedDurationEl) {
    selectedDurationEl.textContent = fmtTime(Math.max(0, range.endSec - range.startSec) / speed);
  }
}

let _formatDropdownCleanup = null;

export function removeBeatLabPanel() {
  if (_formatDropdownCleanup) {
    _formatDropdownCleanup();
    _formatDropdownCleanup = null;
  }
  _destroyDspChain();
  _activeSource = null;
  if (_waveCtrl) {
    _waveCtrl.destroy();
    _waveCtrl = null;
  }
  if (_audioCtx && _audioCtx.state !== 'closed') {
    _audioCtx.close().catch(() => {});
  }
  _audioCtx      = null;
  _origBuffer    = null;
  _peaks         = [];
  _duration      = 0;
  _blFile        = null;
  _state         = DEFAULT_STATE();
  _abMode        = 'processed';
  _activePreset  = null;
  _guidedSlowAmt = 0;

  const panel = document.getElementById('audio-beatlab-panel');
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
        ${buildAudioThumbSvg(_blExt, color, 'dz-ebook-thumb-icon')}
      </div>
      <button class="dz-ebook-thumb-remove" title="Remove file" aria-label="Remove file">&#x2715;</button>
    </div>
    <span class="dz-ebook-thumb-name">${escHtml(file.name)}</span>
    <span class="dz-ebook-thumb-size">${fmtBytes(file.size)}</span>`;

  zone.classList.add('dz-has-ebook-thumb');
  zone.appendChild(wrap);

  wrap.querySelector('.dz-ebook-thumb-remove').addEventListener('click', (e) => {
    e.stopPropagation();
    removeBeatLabPanel();
    resetZoneContent(zone);
    import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
      const t = getActiveTool();
      if (t && _updateDropZoneForTool) _updateDropZoneForTool(t);
    }).catch(() => {});
  });
}

function _knobHTML({ key, label, min, max, step, def, fmt }, val) {
  const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
  return `
    <div class="bl-fader-wrap" data-knob-key="${key}" data-min="${min}" data-max="${max}" data-step="${step}" data-def="${def}">
      <span class="bl-fader-val">${escHtml(fmt(val))}</span>
      <div class="bl-fader-track" role="slider" aria-label="${escHtml(label)}"
           aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${val}">
        <div class="bl-fader-ticks"></div>
        <div class="bl-fader-rail">
          <div class="bl-fader-rail-active" style="height:${pct.toFixed(1)}%"></div>
          <svg class="bl-fader-cap" viewBox="0 0 34 20" style="bottom:${pct.toFixed(1)}%" aria-hidden="true">
            <rect x="1" y="1" width="32" height="18" rx="4" fill="#182a26" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
            <rect x="3" y="3" width="28" height="14" rx="2.5" fill="#0d1b18"/>
            <line x1="6" y1="6.5" x2="28" y2="6.5" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>
            <line x1="5" y1="10" x2="29" y2="10" stroke="var(--eb-color, #FB923C)" stroke-width="2.4" stroke-linecap="round"/>
            <line x1="6" y1="13.5" x2="28" y2="13.5" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>
          </svg>
        </div>
      </div>
      <span class="bl-fader-label">${escHtml(label)}</span>
    </div>`;
}

function _updateKnobElement(wrap, val, fmtFn) {
  const min = parseFloat(wrap.dataset.min);
  const max = parseFloat(wrap.dataset.max);
  const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));

  const railFill = wrap.querySelector('.bl-fader-rail-active');
  const capEl    = wrap.querySelector('.bl-fader-cap');
  const trackEl  = wrap.querySelector('.bl-fader-track');
  const valEl    = wrap.querySelector('.bl-fader-val');
  if (railFill) railFill.style.height = `${pct.toFixed(1)}%`;
  if (capEl)    capEl.style.bottom = `${pct.toFixed(1)}%`;
  if (trackEl)  trackEl.setAttribute('aria-valuenow', String(val));
  if (valEl && fmtFn) valEl.textContent = fmtFn(val);
}

function _findKnobDef(key) {
  if (key === 'guidedSlow') {
    return { key: 'guidedSlow', label: 'Slow Amount', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` };
  }
  if (key === 'guidedSize') {
    return { key: 'guidedSize', label: 'Reverb Size', min: 0, max: 100, step: 1, def: 45, fmt: (v) => `${Math.round(v)}%` };
  }
  if (key === 'guidedWet') {
    return { key: 'guidedWet', label: 'Reverb Wet', min: 0, max: 100, step: 1, def: 0, fmt: (v) => `${Math.round(v)}%` };
  }
  for (const mod of MODULES) {
    const found = mod.knobs.find((k) => k.key === key);
    if (found) return found;
  }
  return null;
}

function _syncAllControls(panel) {
  panel.querySelectorAll('.bl-fader-wrap').forEach((wrap) => {
    const key = wrap.dataset.knobKey;
    const def = _findKnobDef(key);
    if (!def) return;
    let val = 0;
    if (key === 'guidedSlow') val = _guidedSlowAmt;
    else if (key === 'guidedSize') val = _state.reverbSize;
    else if (key === 'guidedWet') val = _state.reverbWet;
    else val = _state[key];
    _updateKnobElement(wrap, val, def.fmt);
  });

  panel.querySelectorAll('.bl-module').forEach((modEl) => {
    const mid = modEl.dataset.moduleId;
    const isByp = !!_state.bypass[mid];
    modEl.classList.toggle('is-bypassed', isByp);
    const btn = modEl.querySelector('.bl-bypass-btn');
    if (btn) {
      btn.classList.toggle('is-bypassed', isByp);
      btn.textContent = isByp ? 'Bypassed' : 'Active';
    }
  });

  const limBtn = panel.querySelector('#bl-limiter-btn');
  if (limBtn) {
    limBtn.classList.toggle('is-on', !!_state.limiter);
    limBtn.textContent = _state.limiter ? 'ON' : 'OFF';
  }

  panel.querySelectorAll('.bl-preset-chip').forEach((chip) => {
    chip.classList.toggle('is-active', chip.dataset.preset === _activePreset);
  });

  _syncDurationLabels(panel);
}

function _schedulePreview() {
  _updateDspParams();
}

function _applyKnobValue(panel, key, rawVal) {
  const def = _findKnobDef(key);
  if (!def) return;
  const clamped = Math.max(def.min, Math.min(def.max, rawVal));
  const snapped = Math.round(clamped / def.step) * def.step;
  const val = Number(snapped.toFixed(3));

  if (key === 'guidedSlow') {
    _guidedSlowAmt = val;
    _state.speed   = Number((1.0 - (val / 100) * 0.28).toFixed(2));
    _state.pitch   = Number((-(val / 100) * 4.0).toFixed(1));
    _state.targetBpm = Math.round(120 * _state.speed);
  } else if (key === 'guidedSize') {
    _state.reverbSize = val;
  } else if (key === 'guidedWet') {
    _state.reverbWet = val;
  } else if (key === 'targetBpm') {
    _state.targetBpm = val;
    _state.speed = Number(Math.max(0.5, Math.min(2.0, val / 120)).toFixed(2));
  } else if (key === 'speed') {
    _state.speed = val;
    _state.targetBpm = Math.round(120 * val);
  } else {
    _state[key] = val;
  }

  // Auto-switch to Custom preset when user modifies any knob
  if (_activePreset && _activePreset !== 'Custom') {
    _activePreset = 'Custom';
  }
  
  // Save to Custom preset in localStorage
  if (_activePreset === 'Custom') {
    _saveCustomPreset(_state);
  }

  _syncAllControls(panel);
  _schedulePreview(panel);
}

function _showBeatLabPanel(file, color) {
  const existing = document.getElementById('audio-beatlab-panel');
  if (existing) existing.remove();

  const explore = document.getElementById('explore-section');
  const host = explore || document.querySelector('.hero-card');
  if (!host) return;

  if (explore) explore.classList.add('is-beatlab-active');

  const panel = document.createElement('div');
  panel.id        = 'audio-beatlab-panel';
  panel.className = 'bl-panel';
  panel.style.setProperty('--eb-color', color);

  const fmtMeta = getAudioFormatMeta(_blExt);

  const presetChips = Object.keys(PRESETS).map((name) =>
    `<button type="button" class="bl-preset-chip" data-preset="${escHtml(name)}">${escHtml(name)}</button>`
  ).join('');

  const modulesHtml = MODULES.map((mod) => `
    <div class="bl-module" data-module-id="${mod.id}">
      <div class="bl-module-head">
        <span class="bl-module-title">${escHtml(mod.title)}</span>
        <button type="button" class="bl-bypass-btn" data-bypass="${mod.id}">Active</button>
      </div>
      <div class="bl-knobs-row">
        ${mod.knobs.map((k) => _knobHTML(k, _state[k.key])).join('')}
        ${mod.hasLimiter ? `
          <div class="bl-limiter-toggle">
            <button type="button" class="bl-limiter-btn is-on" id="bl-limiter-btn">ON</button>
            <span class="bl-fader-label">Limiter</span>
          </div>` : ''}
      </div>
    </div>`).join('');

  panel.innerHTML = `
    <div class="eb-header">
      <span class="eb-header-badge">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="8" cy="12" r="4"/><circle cx="16" cy="12" r="4"/>
          <path d="M4 6h16M4 18h16"/>
        </svg>
        <span class="eb-header-text">
          <strong>${_blExt.toUpperCase()}</strong> &middot; <span id="bl-duration-label">${fmtTime(_duration)}</span> &middot; ${fmtBytes(file.size)}
        </span>
      </span>
      <div class="bl-header-right">
        <div class="bl-ab-switch" role="tablist" aria-label="A/B audio comparison">
          <button type="button" class="bl-ab-btn" data-ab="original">Original</button>
          <button type="button" class="bl-ab-btn is-active" data-ab="processed">Processed</button>
        </div>
        <button class="eb-change-btn" id="bl-change-btn" title="Pick a different file">Change file</button>
      </div>
    </div>

    ${buildWaveformStageHTML(0, _duration, { showTrimHandles: false, showPlayheadTime: true })}
    ${buildTransportControlsHTML(0, _duration, { showLoop: false, showRangeFields: false })}

    <div class="bl-presets-bar">
      <div class="bl-presets-list">
        ${presetChips}
      </div>
    </div>

    <div class="bl-guided-card">
      <div class="bl-disc-wrap" id="bl-disc-wrap" title="Beat Lab Turntable">
        <div class="bl-disc-stage">
          <div class="bl-disc-platter" id="bl-disc-platter">
            <div class="bl-disc-label">
              <span class="bl-disc-icon">${fmtMeta.icon}</span>
            </div>
          </div>
          <div class="bl-disc-sheen"></div>
          <div class="bl-disc-spindle"></div>
        </div>
        <svg class="bl-tonearm" viewBox="0 0 56 122" fill="none" aria-hidden="true">
          <!-- Pivot base & counterweight -->
          <circle cx="42" cy="18" r="11" fill="#0d1e1a" stroke="rgba(255,255,255,0.2)" stroke-width="1.4"/>
          <circle cx="42" cy="18" r="5" fill="#FB923C" fill-opacity="0.85"/>
          <rect x="38" y="3" width="8" height="7" rx="2" fill="#334155" stroke="rgba(255,255,255,0.22)" stroke-width="0.9"/>
          <!-- Tonearm tube -->
          <path d="M42 22 L42 68 L22 102" stroke="#cbd5e1" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M42 22 L42 68 L22 102" stroke="rgba(0,0,0,0.35)" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
          <!-- Headshell & stylus cartridge -->
          <rect x="13" y="99" width="12" height="17" rx="2.5" transform="rotate(30 19 107)" fill="#182a26" stroke="#FB923C" stroke-width="1.4"/>
          <circle cx="15" cy="113" r="2.2" fill="#FB923C"/>
        </svg>
      </div>
      <div class="bl-guided-knobs">
        ${_knobHTML(_findKnobDef('guidedSlow'), _guidedSlowAmt)}
        ${_knobHTML(_findKnobDef('guidedSize'), _state.reverbSize)}
        ${_knobHTML(_findKnobDef('guidedWet'), _state.reverbWet)}
      </div>
      <button type="button" class="bl-adv-toggle is-open" id="bl-adv-toggle">
        <span>Advanced Rack</span>
        <svg class="bl-adv-chevron" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 6l4 4 4-4"/>
        </svg>
      </button>
    </div>

    <div class="bl-rack" id="bl-rack">
      ${modulesHtml}
    </div>

    <section class="bl-export-section" aria-labelledby="bl-export-title">
      <div class="bl-export-head">
        <div class="bl-export-heading">
          <span class="bl-export-title" id="bl-export-title">Export</span>
          <span class="bl-export-subtitle">Save your processed audio</span>
        </div>
        <span class="bl-export-badge">LOCAL EXPORT</span>
      </div>
      <div class="bl-export-controls">
        <label class="bl-export-field bl-export-name-field">
          <span>Filename</span>
          <input class="eb-filename-input" id="bl-filename-input"
                 type="text" placeholder="Output filename"
                 maxlength="120" spellcheck="false"/>
        </label>
        <div class="bl-export-field">
          <span>Format</span>
          <div class="bl-format-dropdown" id="bl-format-dropdown">
            <input type="hidden" id="bl-format-select" value="mp3"/>
            <button type="button" class="bl-format-trigger" id="bl-format-trigger"
                    aria-haspopup="listbox" aria-expanded="false" aria-label="Export format">
              <span class="bl-format-trigger-label">MP3</span>
              <svg class="bl-format-chevron" width="12" height="12" viewBox="0 0 16 16" fill="none"
                   stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M4 6l4 4 4-4"/>
              </svg>
            </button>
            <div class="bl-format-menu" id="bl-format-menu" role="listbox" aria-label="Export format options">
              ${['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'opus', 'wma'].map((fmt) => `
                <button type="button" class="bl-format-option${fmt === 'mp3' ? ' is-selected' : ''}"
                        role="option" data-value="${fmt}" aria-selected="${fmt === 'mp3' ? 'true' : 'false'}">
                  <span>${fmt.toUpperCase()}</span>
                  <svg class="bl-format-check" width="12" height="12" viewBox="0 0 16 16" fill="none"
                       stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M3.5 8.5l3 3 6-6"/>
                  </svg>
                </button>`).join('')}
            </div>
          </div>
        </div>
        <button class="eb-submit-btn bl-export-btn" id="bl-export-btn">Export</button>
      </div>
    </section>`;

  host.appendChild(panel);

  _waveCtrl = createWaveformController({
    panel,
    color,
    duration: _duration,
    peaks: _peaks,
    audioCtx: _audioCtx,
    audioBuffer: _origBuffer,
    minGap: 0.2,
    connectSource: (ctx, src) => {
      _activeSource = src;
      const dsp = _ensureDspChain(ctx);
      src.connect(dsp.input);
      _updateDspParams();
    },
    getPlaybackRate: () => {
      if (_abMode !== 'processed' || _state.bypass?.time) return 1.0;
      return Math.max(0.5, Math.min(2.0, Number(_state.speed) || 1.0));
    },
    onPlaybackButtonsSync: ({ isPlaying }) => {
      const discWrap = panel.querySelector('#bl-disc-wrap');
      const platter  = panel.querySelector('#bl-disc-platter');
      if (discWrap) discWrap.classList.toggle('is-spinning', !!isPlaying);
      if (platter) {
        const spd = (_abMode === 'processed' && !_state.bypass?.time)
          ? Math.max(0.5, Math.min(2.0, Number(_state.speed) || 1.0))
          : 1.0;
        platter.style.animationDuration = `${(11 / spd).toFixed(2)}s`;
      }
    },
    onRangeChange: () => {
      _syncAllControls(panel);
      _schedulePreview(panel);
    },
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
    _syncAllControls(panel);
    setTimeout(() => {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  });

  const filenameInput = panel.querySelector('#bl-filename-input');
  if (filenameInput && _blBaseName) {
    filenameInput.value = `${_blBaseName}_beatlab`;
  }
  const fmtSelect  = panel.querySelector('#bl-format-select');
  const fmtDrop    = panel.querySelector('#bl-format-dropdown');
  const fmtTrigger = panel.querySelector('#bl-format-trigger');
  const fmtLabel   = panel.querySelector('.bl-format-trigger-label');
  const fmtOptions = panel.querySelectorAll('.bl-format-option');

  const setSelectedFormat = (val) => {
    const next = String(val || 'mp3').toLowerCase();
    if (fmtSelect) fmtSelect.value = next;
    if (fmtLabel) fmtLabel.textContent = next.toUpperCase();
    fmtOptions.forEach((opt) => {
      const selected = opt.dataset.value === next;
      opt.classList.toggle('is-selected', selected);
      opt.setAttribute('aria-selected', selected ? 'true' : 'false');
    });
  };

  const closeFormatMenu = () => {
    if (!fmtDrop) return;
    fmtDrop.classList.remove('is-open');
    fmtTrigger?.setAttribute('aria-expanded', 'false');
  };

  if (['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'opus', 'wma'].includes(_blExt)) {
    setSelectedFormat(_blExt);
  }

  if (fmtTrigger && fmtDrop) {
    fmtTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !fmtDrop.classList.contains('is-open');
      fmtDrop.classList.toggle('is-open', willOpen);
      fmtTrigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    fmtOptions.forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        setSelectedFormat(opt.dataset.value);
        closeFormatMenu();
      });
    });

    const onDocClick = (e) => {
      if (!fmtDrop.contains(e.target)) closeFormatMenu();
    };
    const onDocKey = (e) => {
      if (e.key === 'Escape') closeFormatMenu();
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onDocKey);
    _formatDropdownCleanup = () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKey);
    };
  }

  // Change file
  panel.querySelector('#bl-change-btn').addEventListener('click', () => {
    const tool = getActiveTool();
    removeBeatLabPanel();
    const zone = document.getElementById('drop-zone');
    resetZoneContent(zone);
    if (tool) {
      import('../../scripts/dropzone.js').then(({ _updateDropZoneForTool }) => {
        if (_updateDropZoneForTool) _updateDropZoneForTool(tool);
      }).catch(() => {});
    }
  });

  // A/B Toggle
  panel.querySelectorAll('.bl-ab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      _abMode = btn.dataset.ab;
      panel.querySelectorAll('.bl-ab-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.ab === _abMode));
      _syncAllControls(panel);
      _updateDspParams();
    });
  });

  // Advanced Rack Expander
  const advBtn = panel.querySelector('#bl-adv-toggle');
  const rackEl = panel.querySelector('#bl-rack');
  advBtn.addEventListener('click', () => {
    const open = !rackEl.classList.contains('is-collapsed');
    rackEl.classList.toggle('is-collapsed', open);
    advBtn.classList.toggle('is-open', !open);
  });

  // Vertical volume-style fader drag, click-to-set, wheel & double-click reset
  panel.querySelectorAll('.bl-fader-wrap').forEach((wrap) => {
    const key   = wrap.dataset.knobKey;
    const def   = _findKnobDef(key);
    const track = wrap.querySelector('.bl-fader-track');
    if (!def || !track) return;

    let dragging = false;

    const valFromClientY = (clientY) => {
      const rect  = track.getBoundingClientRect();
      const top   = rect.top + 10;
      const h     = Math.max(1, rect.height - 20);
      const ratio = 1 - Math.max(0, Math.min(1, (clientY - top) / h));
      return def.min + ratio * (def.max - def.min);
    };

    track.addEventListener('pointerdown', (e) => {
      dragging = true;
      track.classList.add('is-dragging');
      _applyKnobValue(panel, key, valFromClientY(e.clientY));
      track.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    track.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      _applyKnobValue(panel, key, valFromClientY(e.clientY));
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      track.classList.remove('is-dragging');
      try { track.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);

    track.addEventListener('dblclick', () => {
      _applyKnobValue(panel, key, def.def);
    });
  });

  // Bypass switches
  panel.querySelectorAll('.bl-bypass-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mid = btn.dataset.bypass;
      _state.bypass[mid] = !_state.bypass[mid];
      
      // Auto-switch to Custom preset when user modifies bypass
      if (_activePreset && _activePreset !== 'Custom') {
        _activePreset = 'Custom';
      }
      
      // Save to Custom preset
      if (_activePreset === 'Custom') {
        _saveCustomPreset(_state);
      }
      
      _syncAllControls(panel);
      _schedulePreview(panel);
    });
  });

  // Limiter toggle
  const limBtn = panel.querySelector('#bl-limiter-btn');
  if (limBtn) {
    limBtn.addEventListener('click', () => {
      _state.limiter = !_state.limiter;
      
      // Auto-switch to Custom preset when user modifies limiter
      if (_activePreset && _activePreset !== 'Custom') {
        _activePreset = 'Custom';
      }
      
      // Save to Custom preset
      if (_activePreset === 'Custom') {
        _saveCustomPreset(_state);
      }
      
      _syncAllControls(panel);
      _schedulePreview(panel);
    });
  }

  // Presets
  panel.querySelectorAll('.bl-preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const name = chip.dataset.preset;
      
      // Handle Custom preset differently - load from localStorage
      if (name === 'Custom') {
        _state = _loadCustomPreset();
        _guidedSlowAmt = _state.speed < 1.0 ? Math.round(((1.0 - _state.speed) / 0.28) * 100) : 0;
        _activePreset = 'Custom';
        _syncAllControls(panel);
        _schedulePreview(panel);
        return;
      }
      
      // Load other presets normally
      const preset = PRESETS[name];
      if (!preset) return;
      _state = { ...DEFAULT_STATE(), ...preset, bypass: { ...DEFAULT_STATE().bypass } };
      _guidedSlowAmt = _state.speed < 1.0 ? Math.round(((1.0 - _state.speed) / 0.28) * 100) : 0;
      _activePreset = name;
      _syncAllControls(panel);
      _schedulePreview(panel);
    });
  });

  // Export
  panel.querySelector('#bl-export-btn').addEventListener('click', () => {
    if (!_blFile) return;
    if (_waveCtrl) _waveCtrl.stopPlayback();
    const { startSec, endSec } = _waveCtrl.getRange();
    const outFmt  = fmtSelect ? fmtSelect.value : 'mp3';
    const outName = (filenameInput ? filenameInput.value.trim() : '') || `${_blBaseName}_beatlab`;
    document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    _submitBeatLabExport(_blFile, outFmt, startSec, endSec, outName);
  });
}

export async function handleBeatLabFilePicked(file) {
  if (!file || !_validAudioFile(file)) {
    pushNotification({
      type: 'warning',
      message: 'Unsupported format. Select MP3, WAV/VWAV, FLAC, AAC, OGG, M4A, OPUS, or WMA.',
    });
    return;
  }

  const tool  = getActiveTool();
  const color = tool ? (tool.color || '#FB923C') : '#FB923C';
  const zone  = document.getElementById('drop-zone');

  removeBeatLabPanel();
  showScanProgress(zone, color);

  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (_audioCtx && _audioCtx.state !== 'closed') {
      await _audioCtx.close().catch(() => {});
    }
    _audioCtx = new Ctx();
    const decoded = await decodeAudioWithFallback(file, _audioCtx, { numPeaks: 360 });
    _origBuffer = decoded.audioBuffer;
    _duration   = decoded.duration;
    _peaks      = decoded.peaks;
  } catch (err) {
    resetZoneContent(zone);
    pushNotification({ type: 'error', message: `Could not load audio: ${err.message}` });
    return;
  }

  resetZoneContent(zone);
  _blFile     = file;
  _blBaseName = file.name.replace(/\.[^.]+$/, '');
  _blExt      = (file.name.split('.').pop() || 'mp3').toLowerCase();

  _showThumb(zone, file, color);
  _showBeatLabPanel(file, color);
}

async function _submitBeatLabExport(file, targetFormat, startTime, endTime, outputFilename) {
  const tool = getActiveTool();
  if (!tool) return;

  const zone  = document.getElementById('drop-zone');
  const color = tool.color || '#FB923C';
  const earlyFilename = `${outputFilename}.${targetFormat}`;

  // Snapshot all Beat Lab audio/DSP state synchronously before tearing down the panel
  const stateSnapshot = {
    ..._state,
    bypass: { ...(_state.bypass || {}) },
  };
  const renderSnapshot = {
    origBuffer: _origBuffer,
    sampleRate: _audioCtx?.sampleRate || _origBuffer?.sampleRate || 44100,
    state: stateSnapshot,
    baseName: _blBaseName,
    liveIr: _dsp?.convolver?.buffer || null,
  };

  const abortController = new AbortController();
  const clientJobKey = setBgJob({
    jobId: null,
    tool,
    filename: earlyFilename,
    progress: 10,
    state: 'submitting',
    sse: null,
    abortController,
  });

  const isCancelled = () => !getBgJob(clientJobKey) || abortController.signal.aborted;

  if (_waveCtrl) _waveCtrl.stopPlayback();
  removeBeatLabPanel();
  showProgress(zone, 10, color, 'Rendering Beat Lab audio…', tool.id);
  document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });

  let renderedFile;
  try {
    let lastRenderPct = 10;
    renderedFile = await _renderProcessedWav(renderSnapshot, startTime, endTime, {
      isCancelled,
      onProgress: (ratio) => {
        const pct = Math.max(10, Math.min(35, Math.round(10 + ratio * 25)));
        if (pct <= lastRenderPct) return;
        lastRenderPct = pct;
        const bg = getBgJob(clientJobKey);
        if (bg) {
          bg.progress = pct;
          syncBgJobBar();
        }
        updateProgress(zone, pct, color, tool.id);
      },
    });
  } catch (err) {
    if (!isCancelled()) {
      showError(zone, `Beat Lab render failed: ${err.message}`, tool.id);
      clearBgJob(clientJobKey);
      pushNotification({ type: 'error', message: `Could not render the processed audio: ${err.message}` });
    }
    return;
  }

  if (!renderedFile || isCancelled()) {
    return;
  }

  setBgJob({
    clientId: clientJobKey,
    jobId: null,
    tool,
    filename: earlyFilename,
    progress: 38,
    state: 'submitting',
    sse: null,
    abortController,
  });
  updateProgress(zone, 38, color, tool.id);

  const fd = new FormData();
  fd.append('file', renderedFile, renderedFile.name);
  fd.append('target_format', targetFormat);
  fd.append('params_json', JSON.stringify({
    ...stateSnapshot,
    bypass: {
      time: true,
      reverb: true,
      eq: true,
      space: true,
      vibe: true,
      output: true,
    },
  }));
  fd.append('start_time', '0.000');
  fd.append('output_filename', outputFilename);

  let jobId;
  try {
    const res  = await fetch(`${BACKEND}/api/audio/beat-lab/export`, {
      method: 'POST',
      body: fd,
      signal: abortController.signal,
    });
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
    if (err?.name === 'AbortError' || isCancelled()) return;
    const bg = getBgJob(clientJobKey);
    if (bg) {
      bg.state = 'error';
      syncBgJobBar();
    }
    showError(zone, `Upload failed: ${err.message}`, tool.id);
    clearBgJob(clientJobKey);
    return;
  }

  if (isCancelled()) {
    if (jobId) {
      fetch(`${BACKEND}/api/cancel/${jobId}`, { method: 'POST' }).catch(() => {});
    }
    return;
  }

  const sse   = new EventSource(`${BACKEND}/api/progress/${jobId}`);
  let lastPct = 40;

  setBgJob({ jobId, tool, filename: earlyFilename, progress: 40, state: 'running', sse });
  updateProgress(zone, 40, color, tool.id);

  sse.onmessage = (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    const { state, progress, error } = data;
    const rawPct = typeof progress === 'number' ? progress : lastPct;
    const scaledPct = Math.round(40 + (Math.max(0, Math.min(100, rawPct)) / 100) * 60);
    const pct    = Math.max(lastPct, scaledPct);
    lastPct      = pct;

    const bg = getBgJob(jobId);
    if (bg && bg.jobId === jobId) {
      bg.progress = Math.max(40, Math.min(100, pct));
      bg.state    = state === 'done' ? 'done' : (state === 'error' ? 'error' : 'running');
      if (data.filename) bg.filename = data.filename;
      syncBgJobBar();
    }

    if (state === 'running' || state === 'pending') {
      updateProgress(zone, Math.max(40, Math.min(98, pct)), color, tool.id);
      return;
    }

    sse.close();

    if (state === 'done') {
      updateProgress(zone, 100, color, tool.id);
      const dlName = data.filename || earlyFilename;
      const onReset = () => {
        clearBgJob(jobId, true);
        const activeTool = getActiveTool();
        if (activeTool?.id === tool.id) {
          removeBeatLabPanel();
        }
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
      showError(zone, error || 'Beat Lab export failed. Please try again.', tool.id);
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
