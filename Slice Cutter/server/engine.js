const { AppError } = require('./errors');
const { clampRectToImage, isTinySelection, MIN_CROP_PX } = require('../shared/coordinates');
const { rectangularCrop } = require('./crop');

async function extract(session, request) {
  const mode = request && request.mode;
  const rect = clampRectToImage(request, session.width, session.height);
  if (!rect || rect.width < 1 || rect.height < 1) {
    throw new AppError(400, 'BAD_RECT', 'Selection is outside the image.');
  }
  if (mode === 'rectangular-crop') {
    if (isTinySelection(rect, MIN_CROP_PX)) {
      throw new AppError(400, 'TINY_SELECTION', 'Selection is too small. Drag a larger rectangle.');
    }
    return rectangularCrop(session.buffer, rect);
  }
  throw new AppError(400, 'BAD_MODE', 'Choose Rectangular Crop.');
}

module.exports = { extract };
