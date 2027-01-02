const PREVIEW_CLOSE_MS = 280;

let _activePreview = null;

/** Returns true if the preview is currently open for the given opener element. */
export function isPreviewOpenFor(openerEl) {
  return _activePreview !== null && !_activePreview.closing && _activePreview.returnFocus === openerEl;
}

function _closeImmediately(arg) {
  return arg === true || (arg != null && typeof arg === 'object' && arg.immediate === true);
}

function _reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function _finishPdfPagePreview(state) {
  if (!state || _activePreview !== state) return;
  clearTimeout(state.timer);
  state.element.removeEventListener('animationend', state.onEnd);
  state.element.remove();
  document.removeEventListener('keydown', _handlePreviewKeydown);
  document.body.style.overflow = state.previousOverflow;
  if (state.returnFocus?.isConnected) {
    _setExpandButtonState(state.returnFocus, false);
    state.returnFocus.focus({ preventScroll: true });
  }
  _activePreview = null;
}

export function closePdfPagePreview(arg) {
  if (!_activePreview) return;
  if (_closeImmediately(arg) || _reducedMotion()) {
    _finishPdfPagePreview(_activePreview);
    return;
  }
  if (_activePreview.closing) return;

  const state = _activePreview;
  state.closing = true;
  state.element.classList.add('is-closing');
  state.onEnd = (event) => {
    if (event.target !== state.element || event.animationName !== 'pdfPagePreviewOut') return;
    _finishPdfPagePreview(state);
  };
  state.element.addEventListener('animationend', state.onEnd);
  state.timer = setTimeout(() => _finishPdfPagePreview(state), PREVIEW_CLOSE_MS + 80);
}

function _pointInElement(event, element) {
  const rect = element.getBoundingClientRect();
  return event.clientX >= rect.left && event.clientX <= rect.right
    && event.clientY >= rect.top && event.clientY <= rect.bottom;
}

function _eventHitsCloseButton(event, preview) {
  const button = preview.querySelector('.pdf-page-preview-close');
  if (!button) return false;
  return event.target === button || button.contains(event.target) || _pointInElement(event, button);
}

function _handlePreviewKeydown(event) {
  if (event.key === 'Escape') closePdfPagePreview();
}

/** Swap the expand button between its expand ↔ close (X) icon states. */
function _setExpandButtonState(btn, isClose) {
  btn.setAttribute('aria-label', isClose ? 'Close page preview' : btn.dataset.expandLabel || 'Open page preview');
  btn.setAttribute('title', isClose ? 'Close preview' : 'Open clear page preview');
  btn.classList.toggle('pdf-page-expand--active', isClose);
  btn.innerHTML = isClose
    ? `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
        <path d="m5.5 5.5 9 9m0-9-9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
       </svg>`
    : `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
        <path d="M7 3H3v4M13 3h4v4M17 13v4h-4M7 17H3v-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
       </svg>`;
}

async function _copyPageCanvas(source, rotation) {
  if (source instanceof HTMLImageElement && !source.complete) {
    try {
      await source.decode();
    } catch {
      return null;
    }
  }
  const width = source instanceof HTMLCanvasElement ? source.width : source.naturalWidth;
  const height = source instanceof HTMLCanvasElement ? source.height : source.naturalHeight;
  if (!width || !height) return null;

  const angle = ((rotation % 360) + 360) % 360;
  const swapsDimensions = angle === 90 || angle === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swapsDimensions ? height : width;
  canvas.height = swapsDimensions ? width : height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return null;

  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((angle * Math.PI) / 180);
  context.drawImage(source, -width / 2, -height / 2, width, height);
  return canvas;
}

export async function openPdfPagePreview({ source, pageNumber, color, rotation = 0, opener }) {
  closePdfPagePreview(true);
  const canvas = source && await _copyPageCanvas(source, rotation);
  if (!canvas) return false;

  const preview = document.createElement('div');
  preview.className = 'pdf-page-preview';
  preview.setAttribute('role', 'dialog');
  preview.setAttribute('aria-modal', 'true');
  preview.setAttribute('aria-label', `Page ${pageNumber} preview`);
  preview.style.setProperty('--pdf-preview-color', color || '#00E5C0');
  preview.innerHTML = `
    <div class="pdf-page-preview-frame">
      <button class="pdf-page-preview-close" type="button" aria-label="Close page preview" title="Close preview">
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <path d="m5.5 5.5 9 9m0-9-9 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
      </button>
      <div class="pdf-page-preview-sheet"></div>
    </div>
    <div class="pdf-page-preview-caption">Page ${pageNumber}</div>`;
  preview.querySelector('.pdf-page-preview-sheet').appendChild(canvas);
  // Capture the press even when the page canvas sits over the corner control.
  preview.addEventListener('pointerdown', (event) => {
    if (!_eventHitsCloseButton(event, preview)) return;
    event.preventDefault();
    event.stopPropagation();
    closePdfPagePreview();
  }, true);
  preview.addEventListener('click', (event) => {
    if (event.target === preview || _eventHitsCloseButton(event, preview)) closePdfPagePreview();
  });

  const previousOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  document.body.appendChild(preview);
  document.addEventListener('keydown', _handlePreviewKeydown);

  // Switch opener button to X (close) state
  if (opener) {
    if (!opener.dataset.expandLabel) {
      opener.dataset.expandLabel = opener.getAttribute('aria-label') || 'Open page preview';
    }
    _setExpandButtonState(opener, true);
  }

  _activePreview = { element: preview, returnFocus: opener, previousOverflow };
  const closeButton = preview.querySelector('.pdf-page-preview-close');
  closeButton.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    closePdfPagePreview();
  });
  closeButton.focus();
  return true;
}
