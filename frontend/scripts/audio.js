/**
 * audio.js
 * Renders the Audio format-selection grid into the explore-section container.
 * Called by navigation.js when the user clicks "Audio".
 * The rest of the dashboard stays untouched.
 */

import { setBreadcrumb } from './navigation.js';
import { setActiveTool } from './toolstate.js';
import { getLockedModuleId } from './modulelock.js';
import { isFavourite as _isFavourite } from './favourites.js';
import { smoothScrollTo } from './smoothScroll.js';
import { openAudioRecorderStudio } from '../tools/audio/audio_recorder.js';

// ─── MODULE-LOCK NAVIGATION HOOK ──────────────────────────────────────────────
let _navigateToModule = null;
export function setNavigateToModule(fn) { _navigateToModule = fn; }

function _handleLockedClick(moduleId, toolLabel) {
  if (_navigateToModule) _navigateToModule(moduleId, toolLabel);
}

/** Scroll #main-content to the top of the explore/format view. */
function _scrollToTop() {
  const mainContent = document.getElementById('main-content');
  if (mainContent) smoothScrollTo(mainContent, 0, 220);
}

const AUDIO_FORMATS = [
  {
    id: 'mp3',
    label: 'MP3',
    desc: 'MPEG Audio Layer III',
    ext: '.mp3',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="9" r="3" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="8" cy="9" r="1" fill="currentColor"/>
      <path d="M11 9V4l3-1v3" stroke="currentColor" stroke-width="1.2"
        stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'wav',
    label: 'WAV',
    desc: 'Waveform Audio File',
    ext: '.wav',
    color: '#60A5FA',
    bg: 'rgba(96,165,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <polyline points="1,8 3,8 4,4 5,12 6,6 7,10 8,8 9,5 10,11 11,7 12,9 13,8 15,8"
        stroke="currentColor" stroke-width="1.2" stroke-linecap="round"
        stroke-linejoin="round" fill="none"/>
    </svg>`,
  },
  {
    id: 'flac',
    label: 'FLAC',
    desc: 'Free Lossless Audio Codec',
    ext: '.flac',
    color: '#34D399',
    bg: 'rgba(52,211,153,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <line x1="8"  y1="2"  x2="8"  y2="14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <line x1="5"  y1="4"  x2="5"  y2="12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <line x1="11" y1="4"  x2="11" y2="12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <line x1="2"  y1="6"  x2="2"  y2="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <line x1="14" y1="6"  x2="14" y2="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'aac',
    label: 'AAC',
    desc: 'Advanced Audio Coding',
    ext: '.aac',
    color: '#A78BFA',
    bg: 'rgba(167,139,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <path d="M5 12V6l3-2 3 2v6" stroke="currentColor" stroke-width="1.3"
        stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="5" y1="9" x2="11" y2="9" stroke="currentColor" stroke-width="1.2"
        stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'ogg',
    label: 'OGG',
    desc: 'Ogg Vorbis Audio',
    ext: '.ogg',
    color: '#FBBF24',
    bg: 'rgba(251,191,36,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.3"/>
      <path d="M5.5 8a2.5 2.5 0 0 1 5 0" stroke="currentColor" stroke-width="1.2"
        stroke-linecap="round"/>
      <circle cx="8" cy="8" r="1" fill="currentColor"/>
    </svg>`,
  },
  {
    id: 'wma',
    label: 'WMA',
    desc: 'Windows Media Audio',
    ext: '.wma',
    color: '#F472B6',
    bg: 'rgba(244,114,182,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="5" width="4" height="6" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M6 7l3-2v6l-3-2V7Z" stroke="currentColor" stroke-width="1.2"
        stroke-linejoin="round"/>
      <path d="M11 6.5a2.5 2.5 0 0 1 0 3" stroke="currentColor" stroke-width="1.3"
        stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'm4a',
    label: 'M4A',
    desc: 'MPEG-4 Audio',
    ext: '.m4a',
    color: '#2DD4BF',
    bg: 'rgba(45,212,191,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="9" r="3" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="8" cy="9" r="1" fill="currentColor"/>
      <line x1="11" y1="9" x2="14" y2="9" stroke="currentColor" stroke-width="1.2"
        stroke-linecap="round"/>
      <line x1="14" y1="9" x2="14" y2="5" stroke="currentColor" stroke-width="1.2"
        stroke-linecap="round"/>
      <line x1="14" y1="5" x2="11" y2="5" stroke="currentColor" stroke-width="1.2"
        stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'opus',
    label: 'OPUS',
    desc: 'Opus Interactive Audio',
    ext: '.opus',
    color: '#84CC16',
    bg: 'rgba(132,204,22,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <path d="M4 10V6l4-2 4 2v4l-4 2-4-2Z" stroke="currentColor" stroke-width="1.3"
        stroke-linejoin="round"/>
      <line x1="8" y1="4" x2="8" y2="12" stroke="currentColor" stroke-width="1.1"
        stroke-linecap="round"/>
    </svg>`,
  },
];

const AUDIO_UTILITY_CATEGORY = {
  id: 'utility',
  label: 'Utility Tools',
  desc: 'Trim, split, compress & more',
  color: '#F87171',
  bg: 'rgba(248,113,113,0.15)',
  tag: 'Utility',
  icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <line x1="6" y1="4" x2="6" y2="10"/>
    <circle cx="6" cy="12" r="2"/>
    <line x1="6" y1="14" x2="6" y2="20"/>
    <line x1="12" y1="4" x2="12" y2="6"/>
    <circle cx="12" cy="8" r="2"/>
    <line x1="12" y1="10" x2="12" y2="20"/>
    <line x1="18" y1="4" x2="18" y2="14"/>
    <circle cx="18" cy="16" r="2"/>
    <line x1="18" y1="18" x2="18" y2="20"/>
  </svg>`,
};

const AUDIO_UTILITY_TOOLS = [
  {
    id: 'audio-trim',
    label: 'Audio Trimmer',
    desc: 'Trim audio or split into multiple parts',
    ext: '.mp3,.wav,.vwav,.flac,.aac,.ogg,.m4a,.opus,.wma',
    color: '#F87171',
    bg: 'rgba(248,113,113,0.15)',
    tag: 'Utility',
    mainText: 'Drop any audio file to Trim',
    subText: 'Supports MP3, WAV/VWAV, FLAC, AAC, OGG, M4A, OPUS, and WMA',
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="6" cy="6" r="3"/>
      <circle cx="6" cy="18" r="3"/>
      <line x1="20" y1="4" x2="8.12" y2="15.88"/>
      <line x1="14.47" y1="14.48" x2="20" y2="20"/>
      <line x1="8.12" y1="8.12" x2="12" y2="12"/>
    </svg>`,
  },
  {
    id: 'audio-compressor',
    label: 'Audio Compressor',
    desc: 'Reduce audio size across every supported format',
    ext: '.mp3,.wav,.vwav,.flac,.aac,.ogg,.m4a,.opus,.wma',
    color: '#FBBF24',
    bg: 'rgba(251,191,36,0.15)',
    tag: 'Utility',
    mainText: 'Drop any audio file to Compress',
    subText: 'Supports MP3, WAV/VWAV, FLAC, AAC, OGG, M4A, OPUS, and WMA',
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 5v4M3 7h4M19 5v4M17 7h4M5 19v-4M3 17h4M19 19v-4M17 17h4"/>
      <path d="M7 12h2l1.5-3 3 6 1.5-3H17"/>
    </svg>`,
  },
  {
    id: 'audio-record',
    label: 'Audio Recorder',
    desc: 'Record microphone in-app or in background',
    ext: '.mp3,.wav,.m4a,.ogg,.flac',
    color: '#38BDF8',
    bg: 'rgba(56,189,248,0.15)',
    tag: 'Utility',
    mainText: 'Audio Recorder Studio',
    subText: 'Record in-app or minimize to floating widget',
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="9" y="2" width="6" height="11" rx="3"/>
      <path d="M5 10v1a7 7 0 0 0 14 0v-1"/>
      <line x1="12" y1="18" x2="12" y2="22"/>
      <line x1="8" y1="22" x2="16" y2="22"/>
    </svg>`,
  },
  {
    id: 'audio-beat-lab',
    label: 'Beat Lab',
    desc: 'Slowed + reverb, pitch, EQ, 8D & DJ effects studio',
    ext: '.mp3,.wav,.vwav,.flac,.aac,.ogg,.m4a,.opus,.wma',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    tag: 'Utility',
    mainText: 'Drop any audio file into Beat Lab',
    subText: 'Supports MP3, WAV/VWAV, FLAC, AAC, OGG, M4A, OPUS, and WMA',
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="8" cy="12" r="4"/>
      <circle cx="16" cy="12" r="4"/>
      <path d="M4 6h16M4 18h16"/>
    </svg>`,
  },
];

function formatCardHTML(item) {
  const tag = item.tag || 'Convert';
  const tagCls = item.tag ? `fmt-tag--${item.tag.toLowerCase()}` : 'fmt-tag--tool';
  return `
    <div class="fmt-card fmt-card--audio-fmt" data-fmt="${item.id}" data-id="audio-${item.id}"
         style="--fmt-color:${item.color};--fmt-bg:${item.bg}">
      <div class="fmt-card-top">
        <div class="fmt-icon-box">${item.icon}</div>
        <span class="fmt-arrow">›</span>
      </div>
      <div class="fmt-label">${item.label}</div>
      <div class="fmt-desc">${item.desc}</div>
      <div class="fmt-tag ${tagCls}">${tag}</div>
    </div>`;
}

const AUDIO_CONVERSIONS = {
  mp3: [
    {
      id: 'audio-mp3-to-wav',
      target: 'wav',
      label: 'MP3 to WAV',
      desc: 'Uncompressed lossless Waveform audio',
    },
    {
      id: 'audio-mp3-to-flac',
      target: 'flac',
      label: 'MP3 to FLAC',
      desc: 'Free Lossless Audio Codec',
    },
    {
      id: 'audio-mp3-to-aac',
      target: 'aac',
      label: 'MP3 to AAC',
      desc: 'Advanced Audio Coding stream',
    },
    {
      id: 'audio-mp3-to-ogg',
      target: 'ogg',
      label: 'MP3 to OGG',
      desc: 'Ogg Vorbis open audio',
    },
    {
      id: 'audio-mp3-to-m4a',
      target: 'm4a',
      label: 'MP3 to M4A',
      desc: 'MPEG-4 AAC container audio',
    },
    {
      id: 'audio-mp3-to-opus',
      target: 'opus',
      label: 'MP3 to OPUS',
      desc: 'Opus high-efficiency interactive audio',
    },
    {
      id: 'audio-mp3-to-wma',
      target: 'wma',
      label: 'MP3 to WMA',
      desc: 'Windows Media Audio format',
    },
  ],
  wav: [
    {
      id: 'audio-wav-to-mp3',
      target: 'mp3',
      label: 'WAV to MP3',
      desc: 'MPEG Audio Layer III',
    },
    {
      id: 'audio-wav-to-flac',
      target: 'flac',
      label: 'WAV to FLAC',
      desc: 'Free Lossless Audio Codec',
    },
    {
      id: 'audio-wav-to-aac',
      target: 'aac',
      label: 'WAV to AAC',
      desc: 'Advanced Audio Coding stream',
    },
    {
      id: 'audio-wav-to-ogg',
      target: 'ogg',
      label: 'WAV to OGG',
      desc: 'Ogg Vorbis open audio',
    },
    {
      id: 'audio-wav-to-m4a',
      target: 'm4a',
      label: 'WAV to M4A',
      desc: 'MPEG-4 AAC container audio',
    },
    {
      id: 'audio-wav-to-opus',
      target: 'opus',
      label: 'WAV to OPUS',
      desc: 'Opus high-efficiency interactive audio',
    },
    {
      id: 'audio-wav-to-wma',
      target: 'wma',
      label: 'WAV to WMA',
      desc: 'Windows Media Audio format',
    },
  ],
  flac: [
    {
      id: 'audio-flac-to-mp3',
      target: 'mp3',
      label: 'FLAC to MP3',
      desc: 'MPEG Audio Layer III',
    },
    {
      id: 'audio-flac-to-wav',
      target: 'wav',
      label: 'FLAC to WAV',
      desc: 'Uncompressed lossless Waveform audio',
    },
    {
      id: 'audio-flac-to-aac',
      target: 'aac',
      label: 'FLAC to AAC',
      desc: 'Advanced Audio Coding stream',
    },
    {
      id: 'audio-flac-to-ogg',
      target: 'ogg',
      label: 'FLAC to OGG',
      desc: 'Ogg Vorbis open audio',
    },
    {
      id: 'audio-flac-to-m4a',
      target: 'm4a',
      label: 'FLAC to M4A',
      desc: 'MPEG-4 AAC container audio',
    },
    {
      id: 'audio-flac-to-opus',
      target: 'opus',
      label: 'FLAC to OPUS',
      desc: 'Opus high-efficiency interactive audio',
    },
    {
      id: 'audio-flac-to-wma',
      target: 'wma',
      label: 'FLAC to WMA',
      desc: 'Windows Media Audio format',
    },
  ],
  aac: [
    {
      id: 'audio-aac-to-mp3',
      target: 'mp3',
      label: 'AAC to MP3',
      desc: 'MPEG Audio Layer III',
    },
    {
      id: 'audio-aac-to-wav',
      target: 'wav',
      label: 'AAC to WAV',
      desc: 'Uncompressed lossless Waveform audio',
    },
    {
      id: 'audio-aac-to-flac',
      target: 'flac',
      label: 'AAC to FLAC',
      desc: 'Free Lossless Audio Codec',
    },
    {
      id: 'audio-aac-to-ogg',
      target: 'ogg',
      label: 'AAC to OGG',
      desc: 'Ogg Vorbis open audio',
    },
    {
      id: 'audio-aac-to-m4a',
      target: 'm4a',
      label: 'AAC to M4A',
      desc: 'MPEG-4 AAC container audio',
    },
    {
      id: 'audio-aac-to-opus',
      target: 'opus',
      label: 'AAC to OPUS',
      desc: 'Opus high-efficiency interactive audio',
    },
    {
      id: 'audio-aac-to-wma',
      target: 'wma',
      label: 'AAC to WMA',
      desc: 'Windows Media Audio format',
    },
  ],
  ogg: [
    {
      id: 'audio-ogg-to-mp3',
      target: 'mp3',
      label: 'OGG to MP3',
      desc: 'MPEG Audio Layer III',
    },
    {
      id: 'audio-ogg-to-wav',
      target: 'wav',
      label: 'OGG to WAV',
      desc: 'Uncompressed lossless Waveform audio',
    },
    {
      id: 'audio-ogg-to-flac',
      target: 'flac',
      label: 'OGG to FLAC',
      desc: 'Free Lossless Audio Codec',
    },
    {
      id: 'audio-ogg-to-aac',
      target: 'aac',
      label: 'OGG to AAC',
      desc: 'Advanced Audio Coding stream',
    },
    {
      id: 'audio-ogg-to-m4a',
      target: 'm4a',
      label: 'OGG to M4A',
      desc: 'MPEG-4 AAC container audio',
    },
    {
      id: 'audio-ogg-to-opus',
      target: 'opus',
      label: 'OGG to OPUS',
      desc: 'Opus high-efficiency interactive audio',
    },
    {
      id: 'audio-ogg-to-wma',
      target: 'wma',
      label: 'OGG to WMA',
      desc: 'Windows Media Audio format',
    },
  ],
  wma: [
    {
      id: 'audio-wma-to-mp3',
      target: 'mp3',
      label: 'WMA to MP3',
      desc: 'MPEG Audio Layer III',
    },
    {
      id: 'audio-wma-to-wav',
      target: 'wav',
      label: 'WMA to WAV',
      desc: 'Uncompressed lossless Waveform audio',
    },
    {
      id: 'audio-wma-to-flac',
      target: 'flac',
      label: 'WMA to FLAC',
      desc: 'Free Lossless Audio Codec',
    },
    {
      id: 'audio-wma-to-aac',
      target: 'aac',
      label: 'WMA to AAC',
      desc: 'Advanced Audio Coding stream',
    },
    {
      id: 'audio-wma-to-ogg',
      target: 'ogg',
      label: 'WMA to OGG',
      desc: 'Ogg Vorbis open audio',
    },
    {
      id: 'audio-wma-to-m4a',
      target: 'm4a',
      label: 'WMA to M4A',
      desc: 'MPEG-4 AAC container audio',
    },
    {
      id: 'audio-wma-to-opus',
      target: 'opus',
      label: 'WMA to OPUS',
      desc: 'Opus high-efficiency interactive audio',
    },
  ],
  m4a: [
    {
      id: 'audio-m4a-to-mp3',
      target: 'mp3',
      label: 'M4A to MP3',
      desc: 'MPEG Audio Layer III',
    },
    {
      id: 'audio-m4a-to-wav',
      target: 'wav',
      label: 'M4A to WAV',
      desc: 'Uncompressed lossless Waveform audio',
    },
    {
      id: 'audio-m4a-to-flac',
      target: 'flac',
      label: 'M4A to FLAC',
      desc: 'Free Lossless Audio Codec',
    },
    {
      id: 'audio-m4a-to-aac',
      target: 'aac',
      label: 'M4A to AAC',
      desc: 'Advanced Audio Coding stream',
    },
    {
      id: 'audio-m4a-to-ogg',
      target: 'ogg',
      label: 'M4A to OGG',
      desc: 'Ogg Vorbis open audio',
    },
    {
      id: 'audio-m4a-to-opus',
      target: 'opus',
      label: 'M4A to OPUS',
      desc: 'Opus high-efficiency interactive audio',
    },
    {
      id: 'audio-m4a-to-wma',
      target: 'wma',
      label: 'M4A to WMA',
      desc: 'Windows Media Audio format',
    },
  ],
  opus: [
    {
      id: 'audio-opus-to-mp3',
      target: 'mp3',
      label: 'OPUS to MP3',
      desc: 'MPEG Audio Layer III',
    },
    {
      id: 'audio-opus-to-wav',
      target: 'wav',
      label: 'OPUS to WAV',
      desc: 'Uncompressed lossless Waveform audio',
    },
    {
      id: 'audio-opus-to-flac',
      target: 'flac',
      label: 'OPUS to FLAC',
      desc: 'Free Lossless Audio Codec',
    },
    {
      id: 'audio-opus-to-aac',
      target: 'aac',
      label: 'OPUS to AAC',
      desc: 'Advanced Audio Coding stream',
    },
    {
      id: 'audio-opus-to-ogg',
      target: 'ogg',
      label: 'OPUS to OGG',
      desc: 'Ogg Vorbis open audio',
    },
    {
      id: 'audio-opus-to-m4a',
      target: 'm4a',
      label: 'OPUS to M4A',
      desc: 'MPEG-4 AAC container audio',
    },
    {
      id: 'audio-opus-to-wma',
      target: 'wma',
      label: 'OPUS to WMA',
      desc: 'Windows Media Audio format',
    },
  ],
};

function _formatById(id) {
  return AUDIO_FORMATS.find((f) => f.id === id);
}

/**
 * Shared dark-studio SVG thumbnail (90x116) used across the drop zone,
 * Recent Conversions widget, and Recent section. Renders the matching
 * category icon from AUDIO_FORMATS centered in the card.
 */
export function getAudioFormatMeta(formatId) {
  const key = (formatId || 'mp3').toLowerCase().replace(/^\./, '').replace(/^vwav$/, 'wav');
  return _formatById(key) || AUDIO_FORMATS[0];
}

export function buildAudioThumbSvg(formatId, color, svgClass = 'dz-ebook-thumb-icon') {
  const key = (formatId || 'mp3').toLowerCase().replace(/^\./, '');
  const fmt = _formatById(key) || AUDIO_FORMATS[0];
  const safeColor = color || fmt.color || '#FB923C';
  const innerSvg = fmt.icon
    .replace(/^<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '');

  return `<svg class="${svgClass}" viewBox="0 0 90 116" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:100%;background:#091815">
    <rect x="-2" y="-2" width="94" height="120" fill="#091815"/>
    <circle cx="45" cy="58" r="38" fill="${safeColor}" fill-opacity="0.09"/>
    <circle cx="45" cy="58" r="24" fill="${safeColor}" fill-opacity="0.08"/>
    <rect x="-2" y="0" width="94" height="4" fill="${safeColor}"/>
    <g transform="translate(21, 34) scale(3)" style="color:${safeColor}">
      ${innerSvg}
    </g>
  </svg>`;
}

function conversionCardHTML(srcFmt, item) {
  const targetFmt = _formatById(item.target) || srcFmt;
  const lockedMod = getLockedModuleId(item.id);
  const lockClass = lockedMod ? ' fmt-card--locked' : '';
  const lockAttr  = lockedMod ? ` data-locked-module="${lockedMod}"` : '';
  const isFav     = _isFavourite(item.id);
  const starCls   = isFav ? ' is-fav' : '';
  const starCh    = isFav ? '&#9733;' : '&#9734;';
  const starTitle = isFav ? 'Remove from Favourites' : 'Add to Favourites';

  return `
    <div class="fmt-card fmt-card--audio-conv${lockClass}" data-id="${item.id}"${lockAttr}
         style="--fmt-color:${targetFmt.color};--fmt-bg:${targetFmt.bg}">
      <div class="fmt-card-top">
        <div class="fmt-icon-box">${targetFmt.icon}</div>
        <span class="fmt-arrow">›</span>
      </div>
      <div class="fmt-label">${item.label}</div>
      <div class="fmt-desc">${item.desc}</div>
      <div class="fmt-tag fmt-tag--tool">Convert</div>
      <button class="card-fav-btn${starCls}" type="button" title="${starTitle}" aria-label="${starTitle}" data-fav-id="${item.id}">${starCh}</button>
    </div>`;
}

function renderAudioConversions(container, activateNav, fmt) {
  const items = AUDIO_CONVERSIONS[fmt.id] || [];
  if (!items.length) {
    renderAudioFormatPlaceholder(container, activateNav, fmt);
    return;
  }

  setActiveTool(null);
  setBreadcrumb(['Dashboard', 'Audio', fmt.label]);

  container.innerHTML = `
    <div class="explore-header">
      <button class="fmt-back-btn" title="Back to Audio formats">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.6"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="fmt-category-icon" style="background:${fmt.bg};color:${fmt.color}">
        ${fmt.icon}
      </div>
      <span class="explore-title">${fmt.label} — Conversions</span>
    </div>

    <div class="fmt-grid">
      ${items.map((item) => conversionCardHTML(fmt, item)).join('')}
    </div>
  `;

  container.querySelector('.fmt-back-btn').addEventListener('click', () => {
    renderAudioFormats(container, activateNav);
  });

  container.querySelectorAll('.fmt-card--audio-conv').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-fav-btn')) return;
      const item = items.find((c) => c.id === card.dataset.id);
      if (!item) return;

      if (card.classList.contains('fmt-card--locked')) {
        _handleLockedClick(card.dataset.lockedModule || 'media', item.label);
        return;
      }

      const targetFmt = _formatById(item.target) || fmt;
      setActiveTool({
        id: item.id,
        label: item.label,
        desc: item.desc,
        ext: fmt.ext,
        color: targetFmt.color,
        bg: targetFmt.bg,
        icon: targetFmt.icon,
        mainText: `Drop ${fmt.label} file to Convert to ${targetFmt.label}`,
        subText: `or click to select a ${fmt.ext} file for ${item.label}`,
      });
      _scrollToTop();
    });
  });

  _scrollToTop();
}

function renderAudioFormatPlaceholder(container, activateNav, fmt) {
  setActiveTool(null);
  setBreadcrumb(['Dashboard', 'Audio', fmt.label]);

  container.innerHTML = `
    <div class="explore-header">
      <button class="fmt-back-btn" title="Back to Audio formats">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.6"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="fmt-category-icon" style="background:${fmt.bg};color:${fmt.color}">
        ${fmt.icon}
      </div>
      <span class="explore-title">${fmt.label} — Conversions</span>
    </div>

    <div class="fmt-grid">
      <div class="img-coming-soon">
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" class="img-coming-soon-icon">
          <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/>
          <path d="M12 7v5l3 3" stroke="currentColor" stroke-width="1.5"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <p class="img-coming-soon-title">${fmt.label} Cross-Conversions</p>
        <p class="img-coming-soon-sub">Target format conversion cards for ${fmt.label} (${fmt.ext}) will be added next.</p>
      </div>
    </div>
  `;

  container.querySelector('.fmt-back-btn').addEventListener('click', () => {
    renderAudioFormats(container, activateNav);
  });
  _scrollToTop();
}

function utilityCardHTML(item) {
  const lockedMod = getLockedModuleId(item.id);
  const lockClass = lockedMod ? ' fmt-card--locked' : '';
  const lockAttr  = lockedMod ? ` data-locked-module="${lockedMod}"` : '';
  const isFav     = _isFavourite(item.id);
  const starCls   = isFav ? ' is-fav' : '';
  const starCh    = isFav ? '&#9733;' : '&#9734;';
  const starTitle = isFav ? 'Remove from Favourites' : 'Add to Favourites';

  return `
    <div class="fmt-card fmt-card--audio-util${lockClass}" data-id="${item.id}"${lockAttr}
         style="--fmt-color:${item.color};--fmt-bg:${item.bg}">
      <div class="fmt-card-top">
        <div class="fmt-icon-box">${item.icon}</div>
        <span class="fmt-arrow">›</span>
      </div>
      <div class="fmt-label">${item.label}</div>
      <div class="fmt-desc">${item.desc}</div>
      <div class="fmt-tag fmt-tag--utility">${item.tag || 'Utility'}</div>
      <button class="card-fav-btn${starCls}" type="button" title="${starTitle}" aria-label="${starTitle}" data-fav-id="${item.id}">${starCh}</button>
    </div>`;
}

function renderAudioUtilityView(container, activateNav) {
  const util = AUDIO_UTILITY_CATEGORY;
  setActiveTool(null);
  setBreadcrumb(['Dashboard', 'Audio', util.label]);

  container.innerHTML = `
    <div class="explore-header">
      <button class="fmt-back-btn" title="Back to Audio formats">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.6"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="fmt-category-icon" style="background:${util.bg};color:${util.color}">
        ${util.icon}
      </div>
      <span class="explore-title">Audio — ${util.label}</span>
    </div>

    <div class="fmt-grid">
      ${AUDIO_UTILITY_TOOLS.map((item) => utilityCardHTML(item)).join('')}
    </div>
  `;

  container.querySelector('.fmt-back-btn').addEventListener('click', () => {
    renderAudioFormats(container, activateNav);
  });

  container.querySelectorAll('.fmt-card--audio-util').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-fav-btn')) return;
      const item = AUDIO_UTILITY_TOOLS.find((t) => t.id === card.dataset.id);
      if (!item) return;
      if (card.classList.contains('fmt-card--locked')) {
        _handleLockedClick(card.dataset.lockedModule || 'media', item.label);
        return;
      }
      setActiveTool({
        id: item.id,
        label: item.label,
        desc: item.desc,
        ext: item.ext,
        color: item.color,
        bg: item.bg,
        icon: item.icon,
        mainText: item.mainText,
        subText: item.subText,
      });
      if (item.id === 'audio-record') {
        openAudioRecorderStudio();
      }
      _scrollToTop();
    });
  });

  _scrollToTop();
}

/**
 * Replaces the content of `container` (the explore-section element) with the
 * Audio format-selection grid. The back arrow restores the default grid.
 *
 * @param {HTMLElement} container  - #explore-section
 * @param {Function}    activateNav - navigation.js activateNav()
 */
export function renderAudioFormats(container, activateNav) {
  setActiveTool(null);
  setBreadcrumb(['Dashboard', 'Audio']);
  container.innerHTML = `
    <div class="explore-header">
      <button class="fmt-back-btn" title="Back to Dashboard">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.6"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="fmt-category-icon" style="background:rgba(251,146,60,0.15);color:#FB923C">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <line x1="8"  y1="2"  x2="8"  y2="14" stroke="currentColor" stroke-width="1.4"
            stroke-linecap="round"/>
          <line x1="5"  y1="4"  x2="5"  y2="12" stroke="currentColor" stroke-width="1.4"
            stroke-linecap="round"/>
          <line x1="11" y1="4"  x2="11" y2="12" stroke="currentColor" stroke-width="1.4"
            stroke-linecap="round"/>
          <line x1="2"  y1="6"  x2="2"  y2="10" stroke="currentColor" stroke-width="1.4"
            stroke-linecap="round"/>
          <line x1="14" y1="6"  x2="14" y2="10" stroke="currentColor" stroke-width="1.4"
            stroke-linecap="round"/>
        </svg>
      </div>
      <span class="explore-title">Audio — Choose Format</span>
    </div>

    <div class="fmt-grid">
      ${[...AUDIO_FORMATS, AUDIO_UTILITY_CATEGORY].map((f) => formatCardHTML(f)).join('')}
    </div>
  `;

  // Back button → restore the Explore Tools grid
  container.querySelector('.fmt-back-btn').addEventListener('click', () => {
    activateNav('Dashboard');
  });

  // Format card → open format sub-view (or Utility Tools view)
  container.querySelectorAll('.fmt-card--audio-fmt').forEach((card) => {
    card.addEventListener('click', () => {
      if (card.dataset.fmt === AUDIO_UTILITY_CATEGORY.id) {
        renderAudioUtilityView(container, activateNav);
        return;
      }
      const fmt = AUDIO_FORMATS.find((f) => f.id === card.dataset.fmt);
      if (!fmt) return;
      if (card.classList.contains('fmt-card--locked')) {
        _handleLockedClick('media', fmt.label);
        return;
      }
      renderAudioConversions(container, activateNav, fmt);
    });
  });
}

// Legacy export kept so old callers don't break
export function initAudio() {}

/**
 * Returns all Audio cross-format conversion tools with formatted drop text
 * and category metadata. Used by All Tools and Search Engine.
 */
export function getAllAudioTools() {
  const result = AUDIO_UTILITY_TOOLS.map((item) => ({
    ...item,
    family: 'audio',
    subCategory: 'Utility Tools',
  }));
  for (const fmt of AUDIO_FORMATS) {
    const items = AUDIO_CONVERSIONS[fmt.id] || [];
    for (const item of items) {
      const targetFmt = _formatById(item.target) || fmt;
      result.push({
        ...item,
        ext: fmt.ext,
        color: targetFmt.color,
        bg: targetFmt.bg,
        icon: targetFmt.icon,
        tag: 'Convert',
        mainText: `Drop ${fmt.label} file to Convert to ${targetFmt.label}`,
        subText: `or click to select a ${fmt.ext} file for ${item.label}`,
        family: 'audio',
        subCategory: fmt.label,
      });
    }
  }
  return result;
}

/**
 * Renders the specific Audio source-format conversion panel that contains the given tool.
 * Used when activating a tool from universal search or quick launcher.
 * @param {HTMLElement} container
 * @param {Function} activateNav
 * @param {string} toolId
 */
export function renderAudioToolView(container, activateNav, toolId) {
  if (AUDIO_UTILITY_TOOLS.some((t) => t.id === toolId)) {
    renderAudioUtilityView(container, activateNav);
    return;
  }
  const match = /^audio-([a-z0-9]+)-to-/i.exec(toolId || '');
  const fmt = match ? _formatById(match[1].toLowerCase()) : null;
  if (fmt && (AUDIO_CONVERSIONS[fmt.id] || []).length > 0) {
    renderAudioConversions(container, activateNav, fmt);
    return;
  }
  renderAudioFormats(container, activateNav);
}
