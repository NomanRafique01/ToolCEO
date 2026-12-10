let _activePreview = null;

export function closePdfPagePreview() {
  if (!_activePreview) return;
  const { element, returnFocus, previousOverflow } = _activePreview;
  element.remove();
  document.removeEventListener('keydown', _handlePreviewKeydown);
  document.body.style.overflow = previousOverflow;
  _activePreview = null;
  if (returnFocus?.isConnected) returnFocus.focus();
}

function _handlePreviewKeydown(event) {
  if (event.key === 'Escape') closePdfPagePreview();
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
  closePdfPagePreview();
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
  preview.querySelector('.pdf-page-preview-close').addEventListener('click', closePdfPagePreview);
  preview.addEventListener('click', (event) => {
    if (event.target === preview) closePdfPagePreview();
  });

  const previousOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  document.body.appendChild(preview);
  document.addEventListener('keydown', _handlePreviewKeydown);
  _activePreview = { element: preview, returnFocus: opener, previousOverflow };
  preview.querySelector('.pdf-page-preview-close').focus();
  return true;
}
