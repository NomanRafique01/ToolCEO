(function () {
  const fileInput = document.getElementById('file-input');
  const sourceMeta = document.getElementById('source-meta');
  const status = document.getElementById('status');
  const processing = document.getElementById('processing');
  const processingText = document.getElementById('processing-text');
  const download = document.getElementById('download-zip');
  const assetsApi = window.SliceAssets;
  const api = window.SliceApi;

  let sessionId = null;
  let assets = [];
  let mode = 'rectangular-crop';
  let busy = false;

  const collection = window.SliceCollection.createCollection({
    list: document.getElementById('collection'),
    empty: document.getElementById('collection-empty'),
    count: document.getElementById('asset-count'),
    download,
    modal: document.getElementById('preview-modal'),
    preview: document.getElementById('preview-image'),
    caption: document.getElementById('preview-caption'),
    close: document.getElementById('preview-close'),
  }, {
    onPreview: (asset) => collection.openPreview(asset),
    onDelete: (asset) => deleteAsset(asset),
  });

  const workspace = window.SliceWorkspace.createWorkspace({
    workspace: document.getElementById('workspace'),
    empty: document.getElementById('workspace-empty'),
    scroll: document.getElementById('image-scroll'),
    frame: document.getElementById('image-frame'),
    image: document.getElementById('source-image'),
    selection: document.getElementById('selection-rect'),
  }, {
    onStatus: setStatus,
    onZoom: (zoom) => {
      document.getElementById('zoom-label').textContent = `${Math.round(zoom * 100)}%`;
    },
    onExtract: (selection) => extractSelection(selection),
    onEscape: () => collection.closePreview(),
  });

  collection.render(assets);

  document.getElementById('mode-rect').addEventListener('click', () => setMode('rectangular-crop'));
  document.getElementById('zoom-in').addEventListener('click', () => workspace.zoomBy(1.25));
  document.getElementById('zoom-out').addEventListener('click', () => workspace.zoomBy(0.8));
  document.getElementById('zoom-fit').addEventListener('click', () => workspace.fit());
  document.getElementById('clear-session').addEventListener('click', () => clearSession());
  download.addEventListener('click', () => downloadZip());
  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
  });

  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    const files = event.dataTransfer && event.dataTransfer.files;
    if (!files || !files.length) return;
    if (files.length > 1) setStatus('Multiple files were dropped. Only the first one was used.');
    handleFile(files[0]);
  });

  function setStatus(message, isError) {
    status.textContent = message || '';
    status.classList.toggle('error', Boolean(isError));
  }

  function setBusy(value, text) {
    busy = value;
    workspace.setBusy(value);
    processing.classList.toggle('hidden', !value);
    processingText.textContent = text || 'Working…';
    download.disabled = value || assets.length === 0;
  }

  function setMode(next) {
    mode = next;
    workspace.setMode(next);
    document.getElementById('mode-rect').setAttribute('aria-pressed', String(next === 'rectangular-crop'));
    setStatus('Rectangular Crop: drag to extract the exact rectangle. Existing transparency is preserved.');
  }

  function withFilenames(list) {
    return list
      .slice()
      .sort((a, b) => a.sequence - b.sequence)
      .map((asset, index) => ({ ...asset, filename: assetsApi.exportFilename(index) }));
  }

  function clearAssetUrls() {
    for (const asset of assets) URL.revokeObjectURL(asset.url);
    assets = [];
    collection.render(assets);
  }

  function accepted(file) {
    if (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp') return true;
    return /\.(png|jpe?g|webp)$/i.test(file.name || '');
  }

  async function handleFile(file) {
    if (busy) return;
    fileInput.value = '';
    if (!file) return;
    if (!accepted(file)) {
      setStatus('Unsupported file. Upload a PNG, JPEG, or WebP image.', true);
      return;
    }
    if (!file.size) {
      setStatus('That file is empty.', true);
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setStatus('Image file is larger than 20 MB.', true);
      return;
    }
    const decision = assetsApi.decideUpload(assets.length > 0, assets.length > 0
      ? window.confirm('Replace the current image and clear the extracted assets?')
      : true);
    if (!decision.proceed) {
      setStatus('Upload cancelled. Current assets were kept.');
      return;
    }
    setBusy(true, 'Uploading image…');
    try {
      const created = await api.createSession(file);
      const previous = sessionId;
      sessionId = created.sessionId;
      if (previous) api.deleteSession(previous).catch(() => {});
      clearAssetUrls();
      const format = created.format === 'jpeg' ? 'JPEG' : created.format.toUpperCase();
      sourceMeta.textContent = `${format} · ${created.width}×${created.height}${created.hasAlpha ? ' · has transparency' : ''}`;
      workspace.loadSource(`/api/sessions/${sessionId}/source?t=${Date.now()}`, created.width, created.height);
      setStatus('Image uploaded. Drag on it to extract an asset.');
    } catch (err) {
      setStatus(err.message || 'The image could not be uploaded.', true);
    } finally {
      setBusy(false);
    }
  }

  async function extractSelection(selection) {
    if (busy || !sessionId) return;
    setBusy(true, 'Cropping selection…');
    try {
      const asset = await api.extract(sessionId, selection.mode, selection.rect);
      assets = withFilenames(assets.concat(asset));
      collection.render(assets);
      const warning = asset.warning ? ` ${asset.warning}` : '';
      setStatus(`Added ${asset.filename} (${asset.width}×${asset.height}).`);
    } catch (err) {
      setStatus(err.message || 'Extraction failed.', true);
    } finally {
      setBusy(false);
    }
  }

  async function deleteAsset(asset) {
    if (busy || !sessionId) return;
    try {
      await api.deleteAsset(sessionId, asset.id);
      URL.revokeObjectURL(asset.url);
      assets = withFilenames(assets.filter((item) => item.id !== asset.id));
      collection.render(assets);
      setStatus('Asset deleted.');
    } catch (err) {
      setStatus(err.message || 'The asset could not be deleted.', true);
    }
  }

  async function downloadZip() {
    if (busy || !sessionId || !assets.length) {
      setStatus('Extract at least one asset before downloading.', true);
      return;
    }
    setBusy(true, 'Preparing ZIP…');
    try {
      await api.downloadZip(sessionId);
      setStatus('Download started: slice-cutter-assets.zip');
    } catch (err) {
      setStatus(err.message || 'The ZIP could not be created.', true);
    } finally {
      setBusy(false);
    }
  }

  async function clearSession() {
    if (busy) return;
    if (!sessionId && !assets.length) {
      setStatus('Nothing to clear.');
      return;
    }
    if (assets.length && !window.confirm('Clear the current image and all extracted assets?')) return;
    const previous = sessionId;
    sessionId = null;
    clearAssetUrls();
    workspace.clear();
    sourceMeta.textContent = 'No image loaded';
    if (previous) api.deleteSession(previous).catch(() => {});
    setStatus('Session cleared.');
  }
})();
