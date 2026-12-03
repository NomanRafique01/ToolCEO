const express = require('express');
const multer = require('multer');
const { AppError } = require('./errors');
const { prepareImage, MAX_BYTES } = require('./validate');
const { createSession, getSession, deleteSession } = require('./sessions');
const { extract } = require('./engine');
const { addAsset, listAssets, presentAsset, orderedAssets, removeAsset } = require('./collection');
const { buildZip } = require('./export');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
});

function wrap(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function requireSession(id) {
  if (!id || typeof id !== 'string') {
    throw new AppError(400, 'NO_IMAGE', 'Upload an image before extracting.');
  }
  const session = getSession(id);
  if (!session) {
    throw new AppError(404, 'SESSION_NOT_FOUND', 'This image session is no longer available. Upload the image again.');
  }
  return session;
}

function contentType(format) {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}

function createApiRouter() {
  const router = express.Router();

  router.post('/session', upload.single('image'), wrap(async (req, res) => {
    if (!req.file || !req.file.buffer || !req.file.buffer.length) {
      throw new AppError(400, 'NO_IMAGE', 'Choose an image file to upload.');
    }
    const prepared = await prepareImage(req.file.buffer);
    const session = createSession(prepared);
    res.status(201).json({
      sessionId: session.id,
      width: session.width,
      height: session.height,
      format: session.format,
      hasAlpha: session.hasAlpha,
    });
  }));

  router.get('/sessions/:id', wrap(async (req, res) => {
    const session = requireSession(req.params.id);
    res.json({
      sessionId: session.id,
      width: session.width,
      height: session.height,
      format: session.format,
      hasAlpha: session.hasAlpha,
      assets: listAssets(session),
    });
  }));

  router.get('/sessions/:id/source', wrap(async (req, res) => {
    const session = requireSession(req.params.id);
    res.setHeader('Content-Type', contentType(session.format));
    res.setHeader('Cache-Control', 'no-store');
    res.send(session.buffer);
  }));

  router.delete('/sessions/:id', wrap(async (req, res) => {
    deleteSession(req.params.id);
    res.status(204).end();
  }));

  router.post('/extract', wrap(async (req, res) => {
    const body = req.body || {};
    const session = requireSession(body.sessionId);
    const result = await extract(session, body);
    const asset = addAsset(session, result);
    const view = presentAsset(asset, orderedAssets(session).findIndex((item) => item.id === asset.id));
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Asset-Id', view.id);
    res.setHeader('X-Asset-Width', String(view.width));
    res.setHeader('X-Asset-Height', String(view.height));
    res.setHeader('X-Asset-Method', view.method);
    res.setHeader('X-Asset-Filename', view.filename);
    res.setHeader('X-Asset-Sequence', String(view.sequence));
    if (view.warning) res.setHeader('X-Asset-Warning', view.warning);
    res.send(asset.png);
  }));

  router.delete('/sessions/:id/assets/:assetId', wrap(async (req, res) => {
    const session = requireSession(req.params.id);
    removeAsset(session, req.params.assetId);
    res.status(204).end();
  }));

  router.get('/sessions/:id/export', wrap(async (req, res) => {
    const session = requireSession(req.params.id);
    const zip = await buildZip(session);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="slice-cutter-assets.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(zip);
  }));

  return router;
}

function apiErrorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ code: 'TOO_LARGE', error: 'Image file is larger than 20 MB.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ code: 'BAD_REQUEST', error: 'The request could not be read.' });
  }
  if (err instanceof AppError) {
    return res.status(err.status).json({ code: err.code, error: err.message });
  }
  console.error(err);
  return res.status(500).json({
    code: 'INTERNAL',
    error: 'Something went wrong. Your existing assets were kept.',
  });
}

module.exports = { createApiRouter, apiErrorHandler };
