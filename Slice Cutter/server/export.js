const JSZip = require('jszip');
const { AppError } = require('./errors');
const { orderedAssets, presentAsset } = require('./collection');

async function buildZip(session) {
  const assets = orderedAssets(session);
  if (!assets.length) {
    throw new AppError(400, 'EMPTY_COLLECTION', 'There are no extracted assets to download.');
  }
  try {
    const zip = new JSZip();
    const manifest = {
      generator: 'slice-cutter',
      exportedAt: new Date().toISOString(),
      assets: assets.map((asset, index) => {
        const view = presentAsset(asset, index);
        zip.file(view.filename, asset.png);
        return {
          filename: view.filename,
          width: view.width,
          height: view.height,
          method: view.method,
          sequence: view.sequence,
        };
      }),
    };
    zip.file('manifest.json', JSON.stringify(manifest, null, 2));
    return await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(500, 'ZIP_FAILED', 'The ZIP archive could not be created. Your extracted assets are still in the collection.');
  }
}

module.exports = { buildZip };
