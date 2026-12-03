(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.SliceCoordinates = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MIN_CROP_PX = 4;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isTinySelection(rect, minimum) {
    return !rect || rect.width < minimum || rect.height < minimum;
  }

  function clampRectToImage(rect, imageWidth, imageHeight) {
    let x = Number(rect && rect.x);
    let y = Number(rect && rect.y);
    let width = Number(rect && rect.width);
    let height = Number(rect && rect.height);
    if (![x, y, width, height].every(Number.isFinite)) return null;
    if (width < 0) {
      x += width;
      width = -width;
    }
    if (height < 0) {
      y += height;
      height = -height;
    }
    x = Math.floor(x);
    y = Math.floor(y);
    width = Math.floor(width);
    height = Math.floor(height);
    if (x < 0) {
      width += x;
      x = 0;
    }
    if (y < 0) {
      height += y;
      y = 0;
    }
    if (x > imageWidth) x = imageWidth;
    if (y > imageHeight) y = imageHeight;
    if (x + width > imageWidth) width = imageWidth - x;
    if (y + height > imageHeight) height = imageHeight - y;
    if (width < 0) width = 0;
    if (height < 0) height = 0;
    return { x, y, width, height };
  }

  function clientPointToSource(clientX, clientY, imageRect, naturalWidth, naturalHeight) {
    const relX = (clientX - imageRect.left) / imageRect.width;
    const relY = (clientY - imageRect.top) / imageRect.height;
    return {
      x: clamp(relX, 0, 1) * naturalWidth,
      y: clamp(relY, 0, 1) * naturalHeight,
    };
  }

  function selectionToSourcePixels(clientX1, clientY1, clientX2, clientY2, imageRect, naturalWidth, naturalHeight) {
    if (!(imageRect.width > 0) || !(imageRect.height > 0)) {
      throw new Error('Displayed image has no area.');
    }
    const p1 = clientPointToSource(clientX1, clientY1, imageRect, naturalWidth, naturalHeight);
    const p2 = clientPointToSource(clientX2, clientY2, imageRect, naturalWidth, naturalHeight);
    let left = Math.floor(Math.min(p1.x, p2.x));
    let top = Math.floor(Math.min(p1.y, p2.y));
    let right = Math.ceil(Math.max(p1.x, p2.x));
    let bottom = Math.ceil(Math.max(p1.y, p2.y));
    left = clamp(left, 0, naturalWidth);
    top = clamp(top, 0, naturalHeight);
    right = clamp(right, 0, naturalWidth);
    bottom = clamp(bottom, 0, naturalHeight);
    return { x: left, y: top, width: right - left, height: bottom - top };
  }

  return {
    MIN_CROP_PX,
    clamp,
    isTinySelection,
    clampRectToImage,
    clientPointToSource,
    selectionToSourcePixels,
  };
});
