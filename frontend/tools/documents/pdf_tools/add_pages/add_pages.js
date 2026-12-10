/**
 * tools/documents/pdf_tools/add_pages/add_pages.js
 *
 * Add Pages to PDF tool module — muted-grey card (registered as 'add-pages').
 *
 * Target UX (matches the other PDF tools):
 *   - First PDF dropped is the TARGET document.
 *   - Additional PDFs dropped are page SOURCES (or blank pages can be inserted).
 *   - Insert position + page selection UI lives in _renderAddPagesPanel().
 *
 * This is the registered skeleton: file queue, panel lifecycle and teardown
 * are in place; the processing call to the backend
 * (POST /api/pdf/add-pages/apply) is wired but intentionally shows the
 * "in progress" placeholder until the engine is implemented.
 *
 * Exports:
 *   handleAddPagesFilesPicked(files)  - call when files are chosen while Add Pages is active
 *   removeAddPagesPanel()              - tear down the panel (tool change / reset)
 */

import { getActiveTool } from '../../../../scripts/toolstate.js';
import { pushNotification } from '../../../../scripts/notificationStore.js';

const BACKEND = 'http://127.0.0.1:8765';

// ─── MODULE STATE ─────────────────────────────────────────────────────────────

/** @type {{ file: File, isTarget: boolean, pageCount: number|null }[]} */
let _queue = [];

function _escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── PUBLIC: TEARDOWN ────────────────────────────────────────────────────────

/** Remove the Add Pages panel from the DOM and reset module state. */
export function removeAddPagesPanel() {
  const panel = document.getElementById('add-pages-panel');
  if (panel) panel.remove();
  const zone = document.getElementById('drop-zone');
  if (zone) zone.classList.remove('dz-has-add-pages');
  _queue = [];
}

// ─── PANEL (below drop zone) ──────────────────────────────────────────────────

function _renderAddPagesPanel() {
  const existing = document.getElementById('add-pages-panel');
  if (existing) existing.remove();
  if (_queue.length === 0) return;

  const heroCard = document.querySelector('.hero-card');
  if (!heroCard) return;

  const tool = getActiveTool();
  const color = tool ? (tool.color || '#9CA3AF') : '#9CA3AF';

  const panel = document.createElement('div');
  panel.id = 'add-pages-panel';
  panel.className = 'add-pages-panel';
  panel.style.setProperty('--ap-color', color);

  const target = _queue.find((q) => q.isTarget);
  const sources = _queue.filter((q) => !q.isTarget);

  panel.innerHTML = `
    <div class="ap-summary">
      <div class="ap-summary-target">
        <span class="ap-summary-label">Target PDF</span>
        <span class="ap-summary-name">${_escHtml(target ? target.file.name : '')}</span>
      </div>
      <div class="ap-summary-sources">
        <span class="ap-summary-label">Page sources</span>
        <span class="ap-summary-name">${sources.length ? _escHtml(sources.map((s) => s.file.name).join(', ')) : 'Add source PDFs or blank pages'}</span>
      </div>
    </div>
    <div class="ap-actions">
      <button class="ap-add-btn" id="ap-add-btn" type="button" title="Add another source PDF">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
          <path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
        Add PDF
      </button>
      <button class="ap-apply-btn" id="ap-apply-btn" type="button">Add Pages</button>
    </div>
    <div class="ap-notice" id="ap-notice">
      The Add Pages engine is being finalised — this tool activates in the next update.
    </div>
  `;

  heroCard.appendChild(panel);
  requestAnimationFrame(() => panel.classList.add('add-pages-panel--visible'));

  // Placeholder behaviour until the engine lands: clicking Apply informs the user.
  panel.querySelector('#ap-apply-btn').addEventListener('click', () => {
    pushNotification({
      type: 'info',
      message: 'Add Pages to PDF is almost ready — engine ships in the next update.',
    });
  });
}

// ─── FILE INTAKE ─────────────────────────────────────────────────────────────

/**
 * Entry point wired from dropzone.js when files are dropped/selected while
 * the 'add-pages' tool is active. Mirrors the merger multi-file flow.
 * @param {FileList|File[]} files
 */
export async function handleAddPagesFilesPicked(files) {
  const fileArray = Array.from(files || []);
  if (fileArray.length === 0) return;

  const invalid = fileArray.find(
    (f) => !/\.pdf$/i.test(f.name || '') && f.type !== 'application/pdf',
  );
  if (invalid) {
    pushNotification({
      type: 'warning',
      message: 'Invalid File Format. Please select valid PDF files.',
    });
    return;
  }

  // First drop defines the target; every later file is a page source.
  if (!_queue.some((q) => q.isTarget)) {
    _queue.push({ file: fileArray[0], isTarget: true, pageCount: null });
    for (const f of fileArray.slice(1)) _queue.push({ file: f, isTarget: false, pageCount: null });
  } else {
    for (const f of fileArray) _queue.push({ file: f, isTarget: false, pageCount: null });
  }

  const zone = document.getElementById('drop-zone');
  if (zone) zone.classList.add('dz-has-add-pages');

  _renderAddPagesPanel();

  // Engine endpoint (registered in ENDPOINT_MAP as /api/pdf/add-pages/apply).
  // Submission logic lands with the engine implementation.
  // Reference: fetch(`${BACKEND}/api/pdf/add-pages/apply`, { method: 'POST', body: formData })
}
