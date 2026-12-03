(function () {
  async function errorMessage(response, fallback) {
    try {
      const data = await response.json();
      if (data && data.error) return data.error;
    } catch (err) {
      /* The response was not JSON. */
    }
    return fallback;
  }

  async function createSession(file) {
    const body = new FormData();
    body.append('image', file, file.name || 'upload');
    const response = await fetch('/api/session', { method: 'POST', body });
    if (!response.ok) throw new Error(await errorMessage(response, 'The image could not be uploaded.'));
    return response.json();
  }

  async function deleteSession(sessionId) {
    await fetch(`/api/sessions/${sessionId}`, { method: 'DELETE' });
  }

  async function extract(sessionId, mode, rect) {
    const response = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        mode,
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      }),
    });
    if (!response.ok) throw new Error(await errorMessage(response, 'Extraction failed.'));
    const blob = await response.blob();
    return {
      id: response.headers.get('X-Asset-Id'),
      width: Number(response.headers.get('X-Asset-Width')),
      height: Number(response.headers.get('X-Asset-Height')),
      method: response.headers.get('X-Asset-Method'),
      filename: response.headers.get('X-Asset-Filename'),
      sequence: Number(response.headers.get('X-Asset-Sequence')),
      warning: response.headers.get('X-Asset-Warning'),
      blob,
      url: URL.createObjectURL(blob),
    };
  }

  async function deleteAsset(sessionId, assetId) {
    const response = await fetch(`/api/sessions/${sessionId}/assets/${assetId}`, { method: 'DELETE' });
    if (!response.ok) throw new Error(await errorMessage(response, 'The asset could not be deleted.'));
  }

  async function downloadZip(sessionId) {
    const response = await fetch(`/api/sessions/${sessionId}/export`);
    if (!response.ok) throw new Error(await errorMessage(response, 'The ZIP could not be created.'));
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'slice-cutter-assets.zip';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  window.SliceApi = { createSession, deleteSession, extract, deleteAsset, downloadZip };
})();
