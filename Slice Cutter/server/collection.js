const crypto = require('crypto');
const { AppError } = require('./errors');
const { exportFilename } = require('../shared/assets');

const MAX_ASSETS = 100;

function addAsset(session, result) {
  if (session.assets.length >= MAX_ASSETS) {
    throw new AppError(400, 'TOO_MANY_ASSETS', 'This session already has 100 assets. Delete some or upload a new image.');
  }
  const asset = {
    id: crypto.randomUUID(),
    sequence: session.nextSequence++,
    png: result.png,
    width: result.width,
    height: result.height,
    method: result.method,
    warning: result.warning || null,
    createdAt: Date.now(),
  };
  session.assets.push(asset);
  return asset;
}

function orderedAssets(session) {
  return session.assets.slice().sort((a, b) => a.sequence - b.sequence);
}

function presentAsset(asset, index) {
  return {
    id: asset.id,
    sequence: asset.sequence,
    filename: exportFilename(index),
    width: asset.width,
    height: asset.height,
    method: asset.method,
    warning: asset.warning,
  };
}

function listAssets(session) {
  return orderedAssets(session).map(presentAsset);
}

function removeAsset(session, assetId) {
  const index = session.assets.findIndex((asset) => asset.id === assetId);
  if (index === -1) {
    throw new AppError(404, 'ASSET_NOT_FOUND', 'That asset is not in the collection.');
  }
  session.assets.splice(index, 1);
}

module.exports = { addAsset, listAssets, orderedAssets, presentAsset, removeAsset };
