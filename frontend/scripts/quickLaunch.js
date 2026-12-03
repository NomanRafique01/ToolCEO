/**
 * quickLaunch.js
 * Floating 3x3 Quick-Launch Square controller.
 * Uses the exact PDF tool icons, colors, and existing backend endpoints
 * without modifying any backend conversion logic.
 */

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
  // Slot 4 (center) is reserved for the ToolCEO hub tile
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

let backendUrl = 'http://127.0.0.1:8765';
let currentFilePath = null;
let savedOutputPath = null;
let activeSse = null;

const gridEl = document.getElementById('ql-grid');

const progressViewEl = document.getElementById('ql-progress-view');
const progressIconEl = document.getElementById('ql-progress-icon-wrap');
const progressToolEl = document.getElementById('ql-progress-tool-name');
const progressFileEl = document.getElementById('ql-progress-file-label');
const progressFillEl = document.getElementById('ql-progress-fill');
const progressStatusEl = document.getElementById('ql-progress-status');
const progressPctEl = document.getElementById('ql-progress-pct');
const progressActionsEl = document.getElementById('ql-progress-actions');
const openFolderBtnEl = document.getElementById('ql-open-folder-btn');
const backBtnEl = document.getElementById('ql-back-btn');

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

function closeWindow() {
  if (activeSse) {
    try { activeSse.close(); } catch (_) {}
    activeSse = null;
  }
  window.toolceo?.closeQuickLaunch?.();
}

function renderGrid() {
  gridEl.innerHTML = '';

  // 9 cells: indices 0..3 = tools[0..3], index 4 = center logo, indices 5..8 = tools[4..7]
  for (let i = 0; i < 9; i++) {
    if (i === 4) {
      const center = document.createElement('button');
      center.type = 'button';
      center.className = 'ql-center-tile';
      center.title = 'ToolCEO Quick Launch (click to close)';
      center.innerHTML = `<img src="assets/icon.png" alt="ToolCEO" class="ql-center-logo" />`;
      center.addEventListener('click', closeWindow);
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

function showProgressView(tool, filename) {
  gridEl.hidden = true;
  progressViewEl.hidden = false;
  progressActionsEl.hidden = true;
  savedOutputPath = null;

  progressViewEl.style.setProperty('--ql-color', tool.color);
  progressViewEl.style.setProperty('--ql-bg', tool.bg);
  progressIconEl.innerHTML = tool.icon;
  progressToolEl.textContent = tool.label;
  progressFileEl.textContent = filename;
  setProgress(5, 'Preparing…');
}

function setProgress(pct, statusText) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  progressFillEl.style.width = `${clamped}%`;
  progressPctEl.textContent = `${clamped}%`;
  if (statusText) progressStatusEl.textContent = statusText;
}

function showGridView() {
  if (activeSse) {
    try { activeSse.close(); } catch (_) {}
    activeSse = null;
  }
  progressViewEl.hidden = true;
  gridEl.hidden = false;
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

async function handleToolClick(tool) {
  if (!currentFilePath) {
    // No PDF attached yet (preview/test mode) — do not open a file picker.
    return;
  }

  const inputName = getBasename(currentFilePath);
  const stem = getStem(inputName);
  const defaultOutName = `${stem}${tool.outExt}`;

  showProgressView(tool, inputName);

  // Read local PDF bytes via Electron IPC
  const readRes = await window.toolceo.readLocalFile(currentFilePath);
  if (!readRes?.ok) {
    setProgress(0, `Read failed: ${readRes?.error || 'Cannot open file'}`);
    progressActionsEl.hidden = false;
    openFolderBtnEl.hidden = true;
    return;
  }

  const fileBlob = new Blob([readRes.buffer], { type: 'application/pdf' });
  const fd = new FormData();
  fd.append('file', fileBlob, inputName);
  fd.append('output_filename', stem);

  setProgress(10, 'Uploading to engine…');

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
    setProgress(0, `Failed: ${err.message}`);
    progressActionsEl.hidden = false;
    openFolderBtnEl.hidden = true;
    return;
  }

  const sse = new EventSource(`${backendUrl}/api/progress/${jobId}`);
  activeSse = sse;
  let lastPct = 10;

  sse.onmessage = async (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    const { state, progress, error } = data;
    const pct = typeof progress === 'number' ? Math.max(lastPct, progress) : lastPct;
    lastPct = pct;

    if (state === 'running' || state === 'pending') {
      setProgress(Math.max(10, Math.min(92, pct)), 'Converting…');
      return;
    }

    sse.close();
    activeSse = null;

    if (state === 'done') {
      setProgress(96, 'Saving to folder…');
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

        if (!saveRes?.ok) throw new Error(saveRes?.error || 'Could not save file');

        savedOutputPath = saveRes.savedPath;
        setProgress(100, `Saved: ${getBasename(savedOutputPath)}`);
        openFolderBtnEl.hidden = false;
        progressActionsEl.hidden = false;
      } catch (err) {
        setProgress(0, `Save failed: ${err.message}`);
        openFolderBtnEl.hidden = true;
        progressActionsEl.hidden = false;
      }
      return;
    }

    if (state === 'error') {
      setProgress(0, error || 'Conversion failed');
      openFolderBtnEl.hidden = true;
      progressActionsEl.hidden = false;
    }
  };

  sse.onerror = () => {
    sse.close();
    activeSse = null;
    setProgress(0, 'Lost connection to backend');
    openFolderBtnEl.hidden = true;
    progressActionsEl.hidden = false;
  };
}

// Event wiring
backBtnEl.addEventListener('click', showGridView);
openFolderBtnEl.addEventListener('click', () => {
  if (savedOutputPath) window.toolceo?.showItemInFolder?.(savedOutputPath);
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeWindow();
});
document.addEventListener('pointerleave', () => clearAllHover());
window.addEventListener('blur', () => clearAllHover());

// Listen for file updates from main process
window.toolceo?.onQuickLaunchInit?.(({ filePath, port }) => {
  if (port) backendUrl = `http://127.0.0.1:${port}`;
  if (filePath) setCurrentFile(filePath);
});

// Parse initial query params
const params = new URLSearchParams(window.location.search);
if (params.get('port')) backendUrl = `http://127.0.0.1:${params.get('port')}`;
if (params.get('file')) setCurrentFile(params.get('file'));

renderGrid();
