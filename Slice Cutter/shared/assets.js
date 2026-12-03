(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.SliceAssets = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const METHOD_LABELS = {
    'rectangular-crop': 'Rectangular Crop',
  };

  function exportFilename(index) {
    return `asset-${String(index + 1).padStart(3, '0')}.png`;
  }

  function methodLabel(method) {
    return METHOD_LABELS[method] || method;
  }

  function decideUpload(hasAssets, confirmed) {
    if (!hasAssets) return { proceed: true };
    return { proceed: Boolean(confirmed) };
  }

  return { METHOD_LABELS, exportFilename, methodLabel, decideUpload };
});
