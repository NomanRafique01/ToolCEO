(function () {
  function createWorkspace(elements, hooks) {
    const coords = window.SliceCoordinates;
    let mode = 'rectangular-crop';
    let naturalWidth = 0;
    let naturalHeight = 0;
    let zoom = 1;
    let zoomMode = 'fit';
    let dragging = false;
    let busy = false;
    let imageReady = false;
    let startClient = null;

    const frame = elements.frame;
    const image = elements.image;
    const selection = elements.selection;

    image.addEventListener('dragstart', (event) => event.preventDefault());
    image.addEventListener('load', () => {
      if (image.naturalWidth !== naturalWidth || image.naturalHeight !== naturalHeight) {
        hooks.onStatus('The displayed image does not match the uploaded source. Upload it again.', true);
        imageReady = false;
        return;
      }
      imageReady = true;
      zoomMode = 'fit';
      requestAnimationFrame(fit);
    });
    image.addEventListener('error', () => {
      imageReady = false;
      hooks.onStatus('The image could not be displayed.', true);
    });

    function setMode(next) {
      mode = next;
    }

    function setBusy(value) {
      busy = value;
    }

    function fit() {
      zoomMode = 'fit';
      if (!naturalWidth) return;
      const availableWidth = elements.workspace.clientWidth - 24;
      const availableHeight = elements.workspace.clientHeight - 24;
      if (availableWidth < 40 || availableHeight < 40) return;
      zoom = Math.min(availableWidth / naturalWidth, availableHeight / naturalHeight, 4);
      zoom = Math.max(zoom, 0.05);
      applyZoom();
    }

    function applyZoom() {
      frame.style.width = `${Math.max(1, Math.round(naturalWidth * zoom))}px`;
      frame.style.height = `${Math.max(1, Math.round(naturalHeight * zoom))}px`;
      hooks.onZoom(zoom, zoomMode);
    }

    function zoomBy(factor) {
      if (!imageReady) return;
      zoomMode = 'manual';
      zoom = Math.min(8, Math.max(0.05, zoom * factor));
      applyZoom();
    }

    function loadSource(url, width, height) {
      imageReady = false;
      naturalWidth = width;
      naturalHeight = height;
      elements.empty.classList.add('hidden');
      elements.scroll.classList.remove('hidden');
      image.src = url;
    }

    function clear() {
      imageReady = false;
      dragging = false;
      naturalWidth = 0;
      naturalHeight = 0;
      image.removeAttribute('src');
      selection.classList.add('hidden');
      elements.scroll.classList.add('hidden');
      elements.empty.classList.remove('hidden');
    }

    function hideSelection() {
      selection.classList.add('hidden');
    }

    function updateSelection(clientX, clientY) {
      const rect = frame.getBoundingClientRect();
      const x1 = clampLocal(startClient.x, rect.left, rect.right);
      const y1 = clampLocal(startClient.y, rect.top, rect.bottom);
      const x2 = clampLocal(clientX, rect.left, rect.right);
      const y2 = clampLocal(clientY, rect.top, rect.bottom);
      selection.classList.remove('hidden');
      selection.style.left = `${Math.min(x1, x2) - rect.left}px`;
      selection.style.top = `${Math.min(y1, y2) - rect.top}px`;
      selection.style.width = `${Math.abs(x2 - x1)}px`;
      selection.style.height = `${Math.abs(y2 - y1)}px`;
    }

    frame.addEventListener('pointerdown', (event) => {
      if (!imageReady || busy || event.button !== 0) return;
      event.preventDefault();
      dragging = true;
      startClient = { x: event.clientX, y: event.clientY };
      try { frame.setPointerCapture(event.pointerId); } catch (err) { /* Pointer capture is optional. */ }
      updateSelection(event.clientX, event.clientY);
      hooks.onStatus('Release to crop. Press Esc to cancel.');
    });

    frame.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      updateSelection(event.clientX, event.clientY);
    });

    frame.addEventListener('pointerup', (event) => {
      if (!dragging) return;
      dragging = false;
      const sourceRect = coords.selectionToSourcePixels(
        startClient.x,
        startClient.y,
        event.clientX,
        event.clientY,
        frame.getBoundingClientRect(),
        naturalWidth,
        naturalHeight
      );
      hideSelection();
      if (coords.isTinySelection(sourceRect, coords.MIN_CROP_PX)) {
        hooks.onStatus('Selection is too small. Drag a larger rectangle.', true);
        return;
      }
      hooks.onExtract({ mode, rect: sourceRect });
    });

    frame.addEventListener('pointercancel', () => {
      if (!dragging) return;
      dragging = false;
      hideSelection();
      hooks.onStatus('Selection cancelled.');
    });

    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (dragging) {
        dragging = false;
        hideSelection();
        hooks.onStatus('Selection cancelled.');
        return;
      }
      hooks.onEscape();
    });

    window.addEventListener('resize', () => {
      if (zoomMode === 'fit') fit();
    });

    return { setMode, fit, zoomBy, loadSource, clear, setBusy };
  }

  function clampLocal(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  window.SliceWorkspace = { createWorkspace };
})();
