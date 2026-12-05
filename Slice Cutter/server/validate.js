const sharp = require('sharp');
const { AppError } = require('./errors');

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_DIM = 12000;
const MAX_PIXELS = 40000000;
const SUPPORTED = new Set(['png', 'jpeg', 'webp']);

function assertWithinLimits({ width, height, byteLength }) {
  if (byteLength > MAX_BYTES) {
    throw new AppError(413, 'TOO_LARGE', 'Image file is larger than 20 MB.');
  }
  if (width > MAX_DIM || height > MAX_DIM || width * height > MAX_PIXELS) {
    throw new AppError(
      413,
      'TOO_LARGE',
      `Image is too large. Maximum size is ${MAX_DIM}×${MAX_DIM} and ${MAX_PIXELS.toLocaleString('en-US')} pixels.`
    );
  }
}

async function prepareImage(buffer) {
  assertWithinLimits({ width: 1, height: 1, byteLength: buffer.length });
  let meta;
  try {
    meta = await sharp(buffer, { failOn: 'error' }).metadata();
  } catch (err) {
    throw new AppError(400, 'CORRUPT_IMAGE', 'This file could not be read as an image. It may be corrupt.');
  }
  if (!SUPPORTED.has(meta.format)) {
    throw new AppError(415, 'UNSUPPORTED_FORMAT', 'Unsupported image format. Upload a PNG, JPEG, or WebP file.');
  }
  if (!meta.width || !meta.height) {
    throw new AppError(400, 'CORRUPT_IMAGE', 'The image has invalid dimensions.');
  }
  assertWithinLimits({ width: meta.width, height: meta.height, byteLength: buffer.length });

  let stored = buffer;
  let width = meta.width;
  let height = meta.height;
  let hasAlpha = Boolean(meta.hasAlpha);
  if (meta.orientation && meta.orientation > 1) {
    const pipeline = sharp(buffer).rotate();
    if (meta.format === 'jpeg') {
      stored = await pipeline.jpeg({ quality: 100, chromaSubsampling: '4:4:4' }).toBuffer();
    } else if (meta.format === 'webp') {
      stored = await pipeline.webp({ lossless: true }).toBuffer();
    } else {
      stored = await pipeline.png().toBuffer();
    }
    const rotated = await sharp(stored).metadata();
    width = rotated.width;
    height = rotated.height;
    hasAlpha = Boolean(rotated.hasAlpha);
  }

  return { buffer: stored, width, height, format: meta.format, hasAlpha };
}

module.exports = { prepareImage, assertWithinLimits, MAX_BYTES, MAX_DIM, MAX_PIXELS };
