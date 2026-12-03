/**
 * quickLaunch.js
 * Floating 3x3 Quick-Launch Square controller.
 * - Checks modulelock.js before starting conversion; shows a professional
 *   notification if the required module is not installed.
 * - Hides the 8 surrounding tiles during conversion and renders a circular
 *   progress bar inside the central box matching the tool's accent color.
 * - Shows a checkmark tick on completion, saves silently to the input file's
 *   directory, and auto-closes.
 */

import { loadModuleStatuses, getLockedModuleId, MODULE_INFO } from './modulelock.js';

const PDF_QUICK_TOOLS = [
  {
    id: 'pdf-images',
    label: 'PDF to Images',
    endpoint: '/api/pdf/images/convert',
    outExt: '_images.zip',
    color: '#FBBF24',
    bg: 'rgba(251,191,36,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="3" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="11" cy="5.5" r="0.9" stroke="currentColor" stroke-width="1"/>
      <path d="M9 8l2-2 2 2 1-1 1 1" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'pdf-ppt',
    label: 'PDF to PPT',
    endpoint: '/api/pdf/ppt/convert',
    outExt: '.pptx',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M11 5h2a1 1 0 0 1 0 2h-2V5Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <line x1="11" y1="8" x2="11" y2="9" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'extractor',
    label: 'Extract Images',
    endpoint: '/api/pdf/extractor/extract',
    outExt: '_extracted_images.zip',
    color: '#F472B6',
    bg: 'rgba(244,114,182,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="2" width="9" height="12" rx="1.4" stroke="currentColor" stroke-width="1.3"/>
      <path d="M8 2l3 3H8V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <rect x="5" y="6" width="9" height="7" rx="1.2" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="8" cy="8.3" r="0.9" stroke="currentColor" stroke-width="1"/>
      <path d="M5 12l2.4-2.4 1.8 1.8 1.4-1.4L14 12" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'pdf-excel',
    label: 'PDF to Excel',
    endpoint: '/api/pdf/excel/convert',
    outExt: '.xlsx',
    color: '#34D399',
    bg: 'rgba(52,211,153,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="9" y1="5" x2="15" y2="5" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
      <line x1="9" y1="7" x2="15" y2="7" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
      <line x1="11" y1="5" x2="11" y2="9" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
      <line x1="13" y1="5" x2="13" y2="9" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
    </svg>`,
  },
  // Slot 4 (center) is reserved for the ToolCEO hub / circular progress tile
  {
    id: 'pdf-word',
    label: 'PDF to Word',
    endpoint: '/api/pdf/word/convert',
    outExt: '.docx',
    color: '#60A5FA',
    bg: 'rgba(96,165,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="11" y1="6" x2="13" y2="6" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
      <line x1="11" y1="8" x2="13" y2="8" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'pdf-txt',
    label: 'PDF to TXT',
    endpoint: '/api/pdf/txt/convert',
    outExt: '.txt',
    color: '#A78BFA',
    bg: 'rgba(167,139,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="10" y1="5" x2="15" y2="5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
      <line x1="10" y1="7.5" x2="15" y2="7.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
      <line x1="10" y1="10" x2="13" y2="10" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'compress',
    label: 'Compress PDF',
    endpoint: '/api/pdf/compressor/compress',
    outExt: '_compressed.pdf',
    color: '#A78BFA',
    bg: 'rgba(167,139,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" stroke-width="1.3"/>
      <path d="M5 8h6M8 5v6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M5 5l1.5 1.5M11 5l-1.5 1.5M5 11l1.5-1.5M11 11l-1.5-1.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'pdf-html',
    label: 'PDF to HTML',
    endpoint: '/api/pdf/html/convert',
    outExt: '.html',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M10 4l-1.5 2.5L10 9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M13 4l1.5 2.5L13 9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="11" y1="3.5" x2="12" y2="9.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
];

const RING_CIRCUMFERENCE = 2 * Math.PI * 24; // 150.796

let backendUrl = 'http://127.0.0.1:8765';
let currentFilePath = null;
let activeSse = null;
let isConverting = false;

const shellEl = document.getElementById('ql-shell');
const gridEl = document.getElementById('ql-grid');

let centerTileEl = null;
let ringFillEl = null;
let ringPctEl = null;

function getBasename(p) {
  return p ? p.split(/[\\/]/).pop() : '';
}

function getStem(filename) {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(0, dot) : filename;
}

function setCurrentFile(filePath) {
  currentFilePath = filePath || null;
}

function closeWindow(animate = false) {
  if (activeSse) {
    try { activeSse.close(); } catch (_) {}
    activeSse = null;
  }
  if (animate) {
    shellEl.classList.add('is-closing');
    setTimeout(() => window.toolceo?.closeQuickLaunch?.(), 220);
  } else {
    window.toolceo?.closeQuickLaunch?.();
  }
}

function renderGrid() {
  gridEl.innerHTML = '';

  for (let i = 0; i < 9; i++) {
    if (i === 4) {
      const center = document.createElement('button');
      center.type = 'button';
      center.className = 'ql-center-tile';
      center.title = 'ToolCEO Quick Launch (click to close)';
      center.innerHTML = `
        <img src="assets/icon.png" alt="ToolCEO" class="ql-center-logo" />
        <div class="ql-ring-wrap">
          <svg class="ql-ring-svg" viewBox="0 0 56 56">
            <circle class="ql-ring-track" cx="28" cy="28" r="24" />
            <circle class="ql-ring-fill" cx="28" cy="28" r="24" />
          </svg>
          <span class="ql-ring-pct">0%</span>
          <svg class="ql-tick-svg" viewBox="0 0 24 24" fill="none">
            <path d="M5 12.5L9.5 17L19 7.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
      `;
      center.addEventListener('click', () => {
        if (!isConverting) closeWindow();
      });
      centerTileEl = center;
      ringFillEl = center.querySelector('.ql-ring-fill');
      ringPctEl = center.querySelector('.ql-ring-pct');
      gridEl.appendChild(center);
      continue;
    }

    const tool = PDF_QUICK_TOOLS[i < 4 ? i : i - 1];
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'ql-tile';
    tile.style.setProperty('--ql-color', tool.color);
    tile.style.setProperty('--ql-bg', tool.bg);
    tile.innerHTML = `
      <span class="ql-tile-icon">${tool.icon}</span>
      <span class="ql-tile-label">${tool.label}</span>
    `;
    tile.addEventListener('pointerenter', () => {
      if (isConverting) return;
      clearAllHover(tile);
      tile.classList.add('is-hovered');
    });
    tile.addEventListener('pointerleave', () => {
      tile.classList.remove('is-hovered');
    });
    tile.addEventListener('click', () => handleToolClick(tool));
    gridEl.appendChild(tile);
  }
}

function clearAllHover(exceptTile = null) {
  gridEl.querySelectorAll('.ql-tile.is-hovered').forEach((el) => {
    if (el !== exceptTile) el.classList.remove('is-hovered');
  });
}

function enterCenterProgressMode(tool) {
  isConverting = true;
  clearAllHover();
  gridEl.classList.add('is-converting');
  centerTileEl.style.setProperty('--ql-color', tool.color);
  centerTileEl.classList.remove('is-done');
  centerTileEl.classList.add('is-converting');
  setCenterProgress(5);
}

function setCenterProgress(pct) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const offset = RING_CIRCUMFERENCE * (1 - clamped / 100);
  if (ringFillEl) ringFillEl.style.strokeDashoffset = String(offset);
  if (ringPctEl) ringPctEl.textContent = `${clamped}%`;
}

function exitCenterProgressMode() {
  isConverting = false;
  gridEl.classList.remove('is-converting');
  centerTileEl.classList.remove('is-converting', 'is-done');
}

async function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function waitForBackendReady(maxWaitMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < maxWaitMs) {
    try {
      const res = await fetch(`${backendUrl}/health`);
      if (res.ok) return true;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function handleToolClick(tool) {
  if (isConverting) return;

  // 1. Check module lock status first
  await loadModuleStatuses();
  const lockedModuleId = getLockedModuleId(tool.id);
  if (lockedModuleId) {
    const modName = MODULE_INFO[lockedModuleId]?.name || lockedModuleId;
    window.toolceo?.showQuickLaunchNotice?.({
      title: 'Module Required — ToolCEO',
      body: `Please install ${modName} to use ${tool.label}.`,
    });
    return;
  }

  // 2. Preview/test mode without an attached file: do not open a file picker
  if (!currentFilePath) {
    return;
  }

  const inputName = getBasename(currentFilePath);
  const stem = getStem(inputName);
  const defaultOutName = `${stem}${tool.outExt}`;

  enterCenterProgressMode(tool);

  const backendOk = await waitForBackendReady();
  if (!backendOk) {
    window.toolceo?.showQuickLaunchNotice?.({
      title: 'ToolCEO Engine',
      body: 'Conversion engine is not ready. Please try again.',
    });
    exitCenterProgressMode();
    return;
  }

  const readRes = await window.toolceo.readLocalFile(currentFilePath);
  if (!readRes?.ok) {
    window.toolceo?.showQuickLaunchNotice?.({
      title: 'Conversion Failed',
      body: readRes?.error || 'Could not read the selected PDF file.',
    });
    exitCenterProgressMode();
    return;
  }

  const fileBlob = new Blob([readRes.buffer], { type: 'application/pdf' });
  const fd = new FormData();
  fd.append('file', fileBlob, inputName);
  fd.append('output_filename', stem);

  setCenterProgress(12);

  let jobId;
  try {
    const res = await fetch(`${backendUrl}${tool.endpoint}`, { method: 'POST', body: fd });
    const json = await res.json();
    if (!res.ok) {
      const detail = json.detail;
      const msg = Array.isArray(detail)
        ? detail.map((d) => d.msg || JSON.stringify(d)).join('; ')
        : (typeof detail === 'string' ? detail : `Server error ${res.status}`);
      throw new Error(msg);
    }
    jobId = json.job_id;
  } catch (err) {
    window.toolceo?.showQuickLaunchNotice?.({
      title: `${tool.label} Failed`,
      body: err.message || 'Could not start conversion.',
    });
    exitCenterProgressMode();
    return;
  }

  const sse = new EventSource(`${backendUrl}/api/progress/${jobId}`);
  activeSse = sse;
  let lastPct = 12;

  sse.onmessage = async (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    const { state, progress, error } = data;
    const pct = typeof progress === 'number' ? Math.max(lastPct, progress) : lastPct;
    lastPct = pct;

    if (state === 'running' || state === 'pending') {
      setCenterProgress(Math.max(12, Math.min(92, pct)));
      return;
    }

    sse.close();
    activeSse = null;

    if (state === 'done') {
      setCenterProgress(96);
      try {
        const dlRes = await fetch(`${backendUrl}/api/download/${jobId}`);
        if (!dlRes.ok) throw new Error(`Download failed (${dlRes.status})`);
        const buf = await dlRes.arrayBuffer();
        const base64 = await arrayBufferToBase64(buf);
        const outName = data.filename || defaultOutName;

        const saveRes = await window.toolceo.saveQuickLaunchOutput({
          inputFilePath: currentFilePath,
          outputFilename: outName,
          base64Data: base64,
        });

        if (!saveRes?.ok) throw new Error(saveRes?.error || 'Could not save output file');

        setCenterProgress(100);
        centerTileEl.classList.add('is-done');
        setTimeout(() => closeWindow(true), 1100);
      } catch (err) {
        window.toolceo?.showQuickLaunchNotice?.({
          title: `${tool.label} Failed`,
          body: err.message || 'Failed to save converted file.',
        });
        exitCenterProgressMode();
      }
      return;
    }

    if (state === 'error') {
      window.toolceo?.showQuickLaunchNotice?.({
        title: `${tool.label} Failed`,
        body: error || 'Conversion failed.',
      });
      exitCenterProgressMode();
    }
  };

  sse.onerror = () => {
    sse.close();
    activeSse = null;
    window.toolceo?.showQuickLaunchNotice?.({
      title: 'ToolCEO Engine',
      body: 'Lost connection to the conversion engine.',
    });
    exitCenterProgressMode();
  };
}

// Event wiring
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !isConverting) closeWindow();
});
document.addEventListener('pointerleave', () => clearAllHover());
window.addEventListener('blur', () => clearAllHover());

window.toolceo?.onQuickLaunchInit?.(({ filePath, port }) => {
  if (port) backendUrl = `http://127.0.0.1:${port}`;
  if (filePath) setCurrentFile(filePath);
});

const params = new URLSearchParams(window.location.search);
if (params.get('port')) backendUrl = `http://127.0.0.1:${params.get('port')}`;
if (params.get('file')) setCurrentFile(params.get('file'));

renderGrid();
