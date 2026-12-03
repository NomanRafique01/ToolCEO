const sharp = require('sharp');
const { AppError } = require('./errors');

async function rectangularCrop(buffer, rect) {
  try {
    const png = await sharp(buffer)
      .extract({ left: rect.x, top: rect.y, width: rect.width, height: rect.height })
      .ensureAlpha()
      .png()
      .toBuffer();
    const meta = await sharp(png).metadata();
    if (meta.format !== 'png' || !meta.hasAlpha || meta.width !== rect.width || meta.height !== rect.height) {
      throw new Error('Cropped PNG did not match the selection.');
    }
    return { png, width: meta.width, height: meta.height, method: 'rectangular-crop', warning: null };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(500, 'ENCODE_FAILED', 'Could not encode the cropped image.');
  }
}

module.exports = { rectangularCrop };
