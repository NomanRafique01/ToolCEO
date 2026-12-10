'use strict';

const shellEl = document.getElementById('shell');
const captureButton = document.getElementById('capture');
const captureLabel = document.getElementById('captureLabel');
const autoButton = document.getElementById('autoScroll');
const autoLabel = document.getElementById('autoLabel');
const copyButton = document.getElementById('copy');
const finishButton = document.getElementById('finish');
const cancelButton = document.getElementById('cancel');
const statusLabel = document.getElementById('status');
const metaFrames = document.getElementById('metaFrames');
const metaSize = document.getElementById('metaSize');
const previewScroll = document.getElementById('previewScroll');
const previewImage = document.getElementById('previewImage');

const MAX_STITCH_HEIGHT = 30000;

let stitchedBody = null;
let lastFooter = null;
let footerStripped = false;
let lockedStaticBottom = 0;
let previousFrame = null;
let frameCount = 0;
let busy = false;
let autoRunning = false;

function setStatus(text, tone = '') {
  statusLabel.textContent = text;
  statusLabel.classList.remove('is-active', 'is-error');
  if (tone === 'active') statusLabel.classList.add('is-active');
  if (tone === 'error') statusLabel.classList.add('is-error');
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read the captured screen.'));
    image.src = dataUrl;
  });
}

function imageCanvas(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0);
  return canvas;
}

function getCanvasPixels(canvas) {
  return canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;
}

function rowDifference(dataA, dataB, width, y, xStart, xEnd, step = 4, dockRect = null) {
  let diff = 0;
  let count = 0;
  const rowOffset = y * width * 4;
  const inDockY = dockRect && y >= dockRect.y - 6 && y <= dockRect.y + dockRect.height + 6;
  const effectiveXEnd = inDockY ? Math.min(xEnd, dockRect.x - 10) : xEnd;
  for (let x = xStart; x < effectiveXEnd; x += step) {
    const i = rowOffset + x * 4;
    diff += Math.abs(dataA[i] - dataB[i]) + Math.abs(dataA[i + 1] - dataB[i + 1]) + Math.abs(dataA[i + 2] - dataB[i + 2]);
    count += 3;
  }
  return count > 0 ? diff / count : 0;
}

function detectStaticBands(prevCanvas, currCanvas, dockRect = null, workAreaRect = null) {
  const width = prevCanvas.width;
  const height = prevCanvas.height;
  const dataA = getCanvasPixels(prevCanvas);
  const dataB = getCanvasPixels(currCanvas);

  const workTop = workAreaRect ? Math.max(0, workAreaRect.y) : 0;
  const workBottom = workAreaRect ? Math.min(height, workAreaRect.y + workAreaRect.height) : height;
  const usableH = workBottom - workTop;
  const maxTop = Math.min(workBottom - 140, workTop + Math.floor(usableH * 0.35));
  // Exclude rightmost 28px scrollbar strip so a moving scrollbar thumb never breaks static header/footer detection.
  const xEnd = Math.max(40, width - 28);

  let staticTop = workTop;
  for (let y = workTop; y < maxTop; y += 1) {
    if (rowDifference(dataA, dataB, width, y, 8, xEnd, 6, dockRect) < 2.6) {
      staticTop = y + 1;
    } else {
      break;
    }
  }

  let staticBottom = Math.max(0, height - workBottom);
  const maxBottomOffset = Math.min(Math.floor(usableH * 0.24), workBottom - staticTop - 140);
  for (let offset = 0; offset < maxBottomOffset; offset += 1) {
    const y = workBottom - 1 - offset;
    if (rowDifference(dataA, dataB, width, y, 8, xEnd, 6, dockRect) < 2.6) {
      staticBottom = (height - workBottom) + offset + 1;
    } else {
      break;
    }
  }
  // Keep the work-area's bottom window/frame edge out of each appended viewport strip.
  // The capture can include a several-pixel white separator even when it is not
  // stable enough for the static-band scan to classify as a footer.
  staticBottom = Math.min(Math.floor(height * 0.3), staticBottom + 8);

  // Ensure a usable scrolling band remains.
  if (height - staticTop - staticBottom < 140) {
    return { staticTop: workTop, staticBottom: Math.max(0, height - workBottom), dataA, dataB };
  }
  return { staticTop, staticBottom, dataA, dataB };
}

function detectActiveHorizontalRange(dataA, dataB, width, bandTop, bandBottom, dockRect = null) {
  const usableRight = dockRect ? Math.min(width - 28, Math.max(160, dockRect.x - 16)) : Math.max(80, width - 28);
  const usableLeft = 16;
  const usableW = usableRight - usableLeft;
  if (usableW < 120) return { xStart: usableLeft, xEnd: usableRight };

  const numSlices = 12;
  const sliceW = usableW / numSlices;
  const activeSlices = [];
  for (let s = 0; s < numSlices; s += 1) {
    const sx0 = Math.round(usableLeft + s * sliceW);
    const sx1 = Math.round(usableLeft + (s + 1) * sliceW);
    let diff = 0;
    let samples = 0;
    for (let y = bandTop + 6; y < bandBottom - 6; y += 10) {
      const rowOffset = y * width * 4;
      for (let x = sx0; x < sx1; x += 8) {
        const i = rowOffset + x * 4;
        diff += Math.abs(dataA[i] - dataB[i]) + Math.abs(dataA[i + 1] - dataB[i + 1]) + Math.abs(dataA[i + 2] - dataB[i + 2]);
        samples += 3;
      }
    }
    if (diff / Math.max(samples, 1) >= 1.8) {
      activeSlices.push(s);
    }
  }

  if (activeSlices.length === 0 || activeSlices.length === numSlices) {
    return { xStart: usableLeft, xEnd: usableRight };
  }

  // Find the widest contiguous run of active slices.
  let bestRunStart = activeSlices[0];
  let bestRunLen = 1;
  let curStart = activeSlices[0];
  let curLen = 1;
  for (let i = 1; i < activeSlices.length; i += 1) {
    if (activeSlices[i] === activeSlices[i - 1] + 1) {
      curLen += 1;
      if (curLen > bestRunLen) {
        bestRunLen = curLen;
        bestRunStart = curStart;
      }
    } else {
      curStart = activeSlices[i];
      curLen = 1;
    }
  }

  const xStart = Math.round(usableLeft + bestRunStart * sliceW);
  const xEnd = Math.round(usableLeft + (bestRunStart + bestRunLen) * sliceW);
  return xEnd - xStart >= 120 ? { xStart, xEnd } : { xStart: usableLeft, xEnd: usableRight };
}

function measureBandDifference(dataA, dataB, width, bandTop, bandBottom, dockRect = null) {
  const xEnd = Math.max(40, width - 32);
  let diff = 0;
  let samples = 0;
  for (let y = bandTop + 4; y < bandBottom - 4; y += 8) {
    const inDockY = dockRect && y >= dockRect.y - 6 && y <= dockRect.y + dockRect.height + 6;
    const rowXEnd = inDockY ? Math.min(xEnd, dockRect.x - 10) : xEnd;
    const rowOffset = y * width * 4;
    for (let x = 16; x < rowXEnd; x += 12) {
      const i = rowOffset + x * 4;
      diff += Math.abs(dataA[i] - dataB[i]) + Math.abs(dataA[i + 1] - dataB[i + 1]) + Math.abs(dataA[i + 2] - dataB[i + 2]);
      samples += 3;
    }
  }
  return diff / Math.max(samples, 1);
}

function pickHighContrastRows(data, width, yStart, yEnd, xStart, xEnd, count) {
  const candidates = [];
  for (let y = yStart; y < yEnd; y += 3) {
    const rowOffset = y * width * 4;
    let energy = 0;
    for (let x = xStart; x < xEnd - 4; x += 6) {
      const i = rowOffset + x * 4;
      const j = i + 16;
      energy += Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]);
    }
    candidates.push({ y, energy });
  }
  candidates.sort((a, b) => b.energy - a.energy);
  return candidates.slice(0, count).map((item) => item.y);
}

function findScrollDelta(prevCanvas, currCanvas, dataA, dataB, bandTop, bandBottom, dockRect = null) {
  const width = prevCanvas.width;
  const bandHeight = bandBottom - bandTop;
  const { xStart: activeXStart, xEnd: activeXEnd } = detectActiveHorizontalRange(
    dataA, dataB, width, bandTop, bandBottom, dockRect
  );
  const activeW = Math.max(80, activeXEnd - activeXStart);

  // Stage 1: Dense coarse search (every row, no row skipping) on a downsampled active-scroll band.
  const sampleW = 280;
  const scale = sampleW / activeW;
  const sampleH = Math.max(90, Math.round(bandHeight * scale));
  const makeSample = (source) => {
    const c = document.createElement('canvas');
    c.width = sampleW;
    c.height = sampleH;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, activeXStart, bandTop, activeW, bandHeight, 0, 0, sampleW, sampleH);
    return ctx.getImageData(0, 0, sampleW, sampleH).data;
  };
  const sA = makeSample(prevCanvas);
  const sB = makeSample(currCanvas);

  const minDeltaS = Math.max(3, Math.round(sampleH * 0.04));
  const maxDeltaS = Math.min(sampleH - 14, Math.round(sampleH * 0.88));
  const xSampleEnd = sampleW - 4;
  const coarseScores = [];

  for (let delta = minDeltaS; delta <= maxDeltaS; delta += 1) {
    const overlapH = sampleH - delta;
    let diff = 0;
    let samples = 0;
    for (let y = 0; y < overlapH; y += 1) {
      const ay = (y + delta) * sampleW * 4;
      const by = y * sampleW * 4;
      for (let x = 4; x < xSampleEnd; x += 3) {
        const ai = ay + x * 4;
        const bi = by + x * 4;
        diff += Math.abs(sA[ai] - sB[bi]) + Math.abs(sA[ai + 1] - sB[bi + 1]) + Math.abs(sA[ai + 2] - sB[bi + 2]);
        samples += 3;
      }
    }
    coarseScores.push({ delta, score: diff / Math.max(samples, 1) });
  }

  // Keep the top 3 distinct coarse candidates so sparse white pages don't miss the true minimum.
  coarseScores.sort((a, b) => a.score - b.score);
  const topCandidates = [];
  for (let i = 0; i < coarseScores.length && topCandidates.length < 3; i += 1) {
    const cand = coarseScores[i];
    if (topCandidates.every((prev) => Math.abs(prev.delta - cand.delta) >= 4)) {
      topCandidates.push(cand);
    }
  }
  if (!topCandidates.length) {
    topCandidates.push({ delta: Math.round(sampleH * 0.45), score: Infinity });
  }

  // Stage 2: 1:1 native pixel refinement around each top coarse candidate on active scrolling columns.
  const searchRadius = Math.max(20, Math.ceil(3 / scale) + 8);
  const xStart = activeXStart;
  const xEnd = activeXEnd;

  let bestDelta = Math.max(1, Math.min(bandHeight - 1, Math.round(topCandidates[0].delta / scale)));
  let bestFineScore = Infinity;

  for (let c = 0; c < topCandidates.length; c += 1) {
    const approxDelta = Math.round(topCandidates[c].delta / scale);
    const minFine = Math.max(8, approxDelta - searchRadius);
    const maxFine = Math.min(bandHeight - 16, approxDelta + searchRadius);

    const overlapTop = bandTop + maxFine + 4;
    const overlapBottom = bandBottom - 4;
    if (overlapBottom - overlapTop < 24) continue;
    const rowCount = Math.min(64, overlapBottom - overlapTop);
    const probeRows = Array.from({ length: rowCount }, (_, i) =>
      Math.round(overlapTop + (i * (overlapBottom - overlapTop - 1)) / Math.max(1, rowCount - 1))
    );

    for (let delta = minFine; delta <= maxFine; delta += 1) {
      const rowScores = [];
      for (let r = 0; r < probeRows.length; r += 1) {
        const yA = probeRows[r];
        const yB = yA - delta;
        if (yB < bandTop || yB >= bandBottom) continue;
        const offA = yA * width * 4;
        const offB = yB * width * 4;
        let rowDiff = 0;
        let samples = 0;
        for (let x = xStart; x < xEnd; x += 3) {
          const iA = offA + x * 4;
          const iB = offB + x * 4;
          rowDiff += Math.abs(dataA[iA] - dataB[iB]) + Math.abs(dataA[iA + 1] - dataB[iB + 1]) + Math.abs(dataA[iA + 2] - dataB[iB + 2]);
          samples += 3;
        }
        rowScores.push(rowDiff / Math.max(samples, 1));
      }
      // Animated content and fixed widgets can ruin a few rows. Trim the noisiest
      // fifth so the match is driven by the page content shared across the frames.
      rowScores.sort((a, b) => a - b);
      const keptRows = Math.max(1, Math.ceil(rowScores.length * 0.8));
      const score = rowScores.slice(0, keptRows).reduce((sum, value) => sum + value, 0) / keptRows;
      if (score < bestFineScore) {
        bestFineScore = score;
        bestDelta = delta;
      }
    }
  }

  // Guard against false scroll detection at page bottom (e.g. blinking cursor or animated badge).
  let zeroDiff = 0;
  let zeroSamples = 0;
  for (let y = bandTop + 8; y < bandBottom - 8; y += 12) {
    const off = y * width * 4;
    for (let x = xStart; x < xEnd; x += 6) {
      const i = off + x * 4;
      zeroDiff += Math.abs(dataA[i] - dataB[i]) + Math.abs(dataA[i + 1] - dataB[i + 1]) + Math.abs(dataA[i + 2] - dataB[i + 2]);
      zeroSamples += 3;
    }
  }
  const zeroScore = zeroDiff / Math.max(zeroSamples, 1);
  if (zeroScore < 2.2 && bestFineScore > zeroScore * 0.9) {
    return 0;
  }

  return bestDelta;
}

function healFixedOverlays(bodyCanvas, dataPrev, dataCurr, bandTop, bandBottom, scrollDelta, dockRect = null) {
  const width = bodyCanvas.width;
  const overlapStartY = bandTop + scrollDelta;
  const overlapH = bandBottom - overlapStartY;
  if (overlapH <= 8 || scrollDelta <= 4) return;

  const bodyCtx = bodyCanvas.getContext('2d', { willReadFrequently: true });
  const bodyStartY = bodyCanvas.height - overlapH;
  if (bodyStartY < 0) return;
  const bodyImg = bodyCtx.getImageData(0, bodyStartY, width, overlapH);
  const bodyData = bodyImg.data;

  // Step 1: Flag pixels that stayed identical at (x, y) between prev and curr while differing from uncovered curr(x, y - scrollDelta).
  // Also unconditionally flag our own floating dock rectangle (including its changing live preview).
  const rawMask = new Uint8Array(width * overlapH);
  for (let row = 0; row < overlapH; row += 1) {
    const y = overlapStartY + row;
    const inDockY = dockRect && y >= dockRect.y - 6 && y <= dockRect.y + dockRect.height + 6;
    const offY = y * width * 4;
    const offUncovered = (y - scrollDelta) * width * 4;
    const maskRow = row * width;

    for (let x = 0; x < width; x += 1) {
      if (inDockY && x >= dockRect.x - 6 && x <= dockRect.x + dockRect.width + 6) {
        rawMask[maskRow + x] = 1;
        continue;
      }
      const i = offY + x * 4;
      const iu = offUncovered + x * 4;
      const staticDiff =
        Math.abs(dataPrev[i] - dataCurr[i]) +
        Math.abs(dataPrev[i + 1] - dataCurr[i + 1]) +
        Math.abs(dataPrev[i + 2] - dataCurr[i + 2]);
      if (staticDiff > 24) continue;

      const uncoveredDiff =
        Math.abs(dataCurr[i] - dataCurr[iu]) +
        Math.abs(dataCurr[i + 1] - dataCurr[iu + 1]) +
        Math.abs(dataCurr[i + 2] - dataCurr[iu + 2]);
      if (uncoveredDiff > 18) {
        rawMask[maskRow + x] = 1;
      }
    }
  }

  // Step 2: Exclude full-height static columns (fixed sidebars, window margins, scrollbar tracks)
  // so they are never smeared or corrupted; only heal localized floating overlays.
  const colCounts = new Int32Array(width);
  for (let row = 0; row < overlapH; row += 1) {
    const maskRow = row * width;
    for (let x = 0; x < width; x += 1) {
      if (rawMask[maskRow + x]) colCounts[x] += 1;
    }
  }
  const maxColStaticRows = Math.floor(overlapH * 0.58);
  const scrollbarGuardX = Math.max(0, width - 24);
  for (let x = 0; x < width; x += 1) {
    const inDockX = dockRect && x >= dockRect.x - 6 && x <= dockRect.x + dockRect.width + 6;
    if (!inDockX && (colCounts[x] > maxColStaticRows || x >= scrollbarGuardX)) {
      for (let row = 0; row < overlapH; row += 1) {
        rawMask[row * width + x] = 0;
      }
    }
  }

  // Step 3: Filter out isolated 1px coincidences (require >= 3 static pixels in a 5px horizontal window
  // and >= 2 in a 3px vertical window), then dilate by 3px to erase soft drop shadows of floating widgets.
  const cleanMask = new Uint8Array(width * overlapH);
  for (let row = 1; row < overlapH - 1; row += 1) {
    const maskRow = row * width;
    const prevRow = (row - 1) * width;
    const nextRow = (row + 1) * width;
    for (let x = 2; x < width - 2; x += 1) {
      const hSum = rawMask[maskRow + x - 2] + rawMask[maskRow + x - 1] + rawMask[maskRow + x] + rawMask[maskRow + x + 1] + rawMask[maskRow + x + 2];
      const vSum = rawMask[prevRow + x] + rawMask[maskRow + x] + rawMask[nextRow + x];
      if (hSum >= 3 && vSum >= 2) cleanMask[maskRow + x] = 1;
    }
  }

  let healedAny = false;
  for (let row = 0; row < overlapH; row += 1) {
    const y = overlapStartY + row;
    const offUncovered = (y - scrollDelta) * width * 4;
    const offBody = row * width * 4;
    const rMin = Math.max(0, row - 3);
    const rMax = Math.min(overlapH - 1, row + 3);

    for (let x = 0; x < width; x += 1) {
      let masked = cleanMask[row * width + x];
      if (!masked) {
        const xMin = Math.max(0, x - 3);
        const xMax = Math.min(width - 1, x + 3);
        outer: for (let ry = rMin; ry <= rMax; ry += 1) {
          const rOff = ry * width;
          for (let rx = xMin; rx <= xMax; rx += 1) {
            if (cleanMask[rOff + rx]) {
              masked = 1;
              break outer;
            }
          }
        }
      }
      if (masked) {
        const iu = offUncovered + x * 4;
        const ib = offBody + x * 4;
        bodyData[ib] = dataCurr[iu];
        bodyData[ib + 1] = dataCurr[iu + 1];
        bodyData[ib + 2] = dataCurr[iu + 2];
        bodyData[ib + 3] = 255;
        healedAny = true;
      }
    }
  }

  if (healedAny) {
    bodyCtx.putImageData(bodyImg, 0, bodyStartY);
  }
}

function cropCanvas(source, sy, sh) {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = sh;
  canvas.getContext('2d').drawImage(source, 0, sy, source.width, sh, 0, 0, source.width, sh);
  return canvas;
}

function composeFinalCanvas() {
  if (!stitchedBody) return null;
  if (!lastFooter || lastFooter.height <= 0) return stitchedBody;
  const out = document.createElement('canvas');
  out.width = stitchedBody.width;
  out.height = stitchedBody.height + lastFooter.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(stitchedBody, 0, 0);
  ctx.drawImage(lastFooter, 0, stitchedBody.height);
  return out;
}

function updatePreview() {
  const composed = composeFinalCanvas();
  if (!composed) return;
  metaFrames.innerHTML = `<strong>${frameCount}</strong> ${frameCount === 1 ? 'section' : 'sections'}`;
  metaSize.textContent = `${composed.width.toLocaleString()} × ${composed.height.toLocaleString()} px`;

  // Generate a scaled preview image so the floating dock stays snappy even at 15,000+ px.
  const maxPreviewW = 620;
  if (composed.width > maxPreviewW) {
    const scale = maxPreviewW / composed.width;
    const pCanvas = document.createElement('canvas');
    pCanvas.width = maxPreviewW;
    pCanvas.height = Math.max(1, Math.round(composed.height * scale));
    pCanvas.getContext('2d').drawImage(composed, 0, 0, pCanvas.width, pCanvas.height);
    previewImage.src = pCanvas.toDataURL('image/jpeg', 0.88);
  } else {
    previewImage.src = composed.toDataURL('image/png');
  }

  requestAnimationFrame(() => {
    previewScroll.scrollTop = previewScroll.scrollHeight;
  });
}

function enterActiveDock() {
  if (!shellEl.classList.contains('has-preview')) {
    shellEl.classList.add('has-preview');
    autoButton.classList.remove('hidden');
    copyButton.classList.remove('hidden');
    finishButton.classList.remove('hidden');
    const availW = window.screen?.availWidth || 1280;
    const availH = window.screen?.availHeight || 720;
    const targetW = Math.round(Math.max(304, Math.min(384, availW * 0.21)));
    const targetH = Math.round(Math.max(210, Math.min(268, availH * 0.24)));
    window.toolceo.invoke('long-screenshot:resize', { width: targetW, height: targetH }).catch(() => {});
  }
  captureButton.innerHTML = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3.5v11.5m0 0 4-4m-4 4-4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Scroll</span>';
  captureButton.title = 'Scroll screen down and capture next section';
  captureButton.setAttribute('aria-label', 'Scroll screen down and capture next section');
}

function setBusy(value) {
  busy = value;
  captureButton.disabled = value || autoRunning;
  copyButton.disabled = value || autoRunning || frameCount === 0;
  finishButton.disabled = value || autoRunning || frameCount === 0;
  cancelButton.disabled = value && !autoRunning;
}

function stitchFrame(frame, dockRect = null, workAreaRect = null) {
  if (!stitchedBody) {
    stitchedBody = frame;
    previousFrame = frame;
    frameCount = 1;
    enterActiveDock();
    updatePreview();
    setStatus('Click Scroll or Auto to extend', 'active');
    return { appended: true };
  }

  const { staticTop, staticBottom, dataA, dataB } = detectStaticBands(previousFrame, frame, dockRect, workAreaRect);
  const effectiveBottom = footerStripped ? lockedStaticBottom : staticBottom;
  const bandTop = staticTop;
  const bandBottom = Math.max(bandTop + 120, frame.height - effectiveBottom);

  const diff = measureBandDifference(dataA, dataB, frame.width, bandTop, bandBottom, dockRect);
  if (diff < 1.15) {
    setStatus('Reached bottom · ready to save', 'active');
    return { appended: false, reachedBottom: true };
  }

  const scrollDelta = findScrollDelta(previousFrame, frame, dataA, dataB, bandTop, bandBottom, dockRect);
  if (scrollDelta <= 2) {
    setStatus('Reached bottom · ready to save', 'active');
    return { appended: false, reachedBottom: true };
  }

  if (!footerStripped && effectiveBottom > 0) {
    lockedStaticBottom = effectiveBottom;
    stitchedBody = cropCanvas(stitchedBody, 0, Math.max(1, stitchedBody.height - lockedStaticBottom));
    footerStripped = true;
  }

  const totalIfAdded = stitchedBody.height + scrollDelta + (lockedStaticBottom || 0);
  if (totalIfAdded > MAX_STITCH_HEIGHT) {
    setStatus('Max length reached · ready to save', 'error');
    return { appended: false, maxReached: true };
  }

  const nextBody = document.createElement('canvas');
  nextBody.width = stitchedBody.width;
  nextBody.height = stitchedBody.height + scrollDelta;
  const ctx = nextBody.getContext('2d');
  ctx.drawImage(stitchedBody, 0, 0);
  // Draw only the newly revealed content band [bandBottom - scrollDelta .. bandBottom).
  ctx.drawImage(
    frame,
    0,
    bandBottom - scrollDelta,
    frame.width,
    scrollDelta,
    0,
    stitchedBody.height,
    frame.width,
    scrollDelta
  );
  stitchedBody = nextBody;
  if (lockedStaticBottom > 0) {
    lastFooter = cropCanvas(frame, frame.height - lockedStaticBottom, lockedStaticBottom);
  }
  previousFrame = frame;
  frameCount += 1;
  updatePreview();
  setStatus(`${frameCount} sections stitched`, 'active');
  return { appended: true };
}

if (typeof window.toolceo?.onLongScreenshotStatus === 'function') {
  window.toolceo.onLongScreenshotStatus((payload) => {
    if (payload?.phase === 'waiting' && (busy || autoRunning)) {
      setStatus('Waiting for page to load…', 'active');
    }
  });
}

async function captureInitialOrScrollStep() {
  if (busy) return;
  setBusy(true);
  const isFirst = frameCount === 0;
  setStatus(isFirst ? 'Capturing screen…' : 'Scrolling & capturing…', 'active');
  try {
    const channel = isFirst ? 'long-screenshot:capture-screen' : 'long-screenshot:scroll-and-capture';
    const result = isFirst
      ? await window.toolceo.invoke(channel)
      : await window.toolceo.invoke(channel, { waitForLoad: true, maxWaitMs: 3500 });
    if (result?.aborted) return;
    if (!result?.ok) throw new Error(result?.error || 'Screen capture failed.');
    if (!isFirst && result.scrolled === false) {
      throw new Error('The active app did not scroll. Try another scrollable area or scroll it manually, then capture again.');
    }
    const frame = imageCanvas(await loadImage(result.dataUrl));
    stitchFrame(frame, result.dockRect || null, result.workAreaRect || null);
  } catch (error) {
    setStatus(error.message || 'Capture failed', 'error');
  } finally {
    setBusy(false);
  }
}

async function runAutoScrollLoop() {
  if (frameCount === 0 || busy) return;
  autoRunning = true;
  autoButton.classList.add('is-running');
  autoLabel.textContent = 'Stop';
  autoButton.title = 'Stop auto-scroll';
  setBusy(true);

  try {
    while (autoRunning) {
      setStatus('Auto-scrolling…', 'active');
      const result = await window.toolceo.invoke('long-screenshot:scroll-and-capture', {
        waitForLoad: true,
        maxWaitMs: 4500,
      });
      if (!autoRunning || result?.aborted) break;
      if (!result?.ok) throw new Error(result?.error || 'Screen capture failed.');
      if (result.scrolled === false) {
        throw new Error('The active app did not scroll. Try another scrollable area or scroll it manually, then capture again.');
      }
      const frame = imageCanvas(await loadImage(result.dataUrl));
      const outcome = stitchFrame(frame, result.dockRect || null, result.workAreaRect || null);
      if (!outcome.appended) break;
      await new Promise((resolve) => setTimeout(resolve, 260));
    }
  } catch (error) {
    setStatus(error.message || 'Auto-scroll stopped', 'error');
  } finally {
    autoRunning = false;
    autoButton.classList.remove('is-running');
    autoLabel.textContent = 'Auto';
    autoButton.title = 'Auto-scroll and capture continuously';
    setBusy(false);
  }
}

function toggleAutoScroll() {
  if (autoRunning) {
    autoRunning = false;
    window.toolceo.invoke('long-screenshot:abort-wait').catch(() => {});
    setStatus(`${frameCount} sections · paused`, 'active');
    return;
  }
  runAutoScrollLoop();
}

async function copyCapture() {
  const composed = composeFinalCanvas();
  if (busy || !composed) return;
  setBusy(true);
  setStatus('Copying PNG…', 'active');
  try {
    const result = await window.toolceo.invoke('long-screenshot:copy', composed.toDataURL('image/png'));
    if (!result?.ok) throw new Error(result?.error || 'Could not copy screenshot.');
    setStatus('Copied to clipboard', 'active');
  } catch (error) {
    setStatus(error.message || 'Copy failed', 'error');
  } finally {
    setBusy(false);
  }
}

async function finishCapture() {
  const composed = composeFinalCanvas();
  if (busy || !composed) return;
  setBusy(true);
  setStatus('Saving PNG…', 'active');
  try {
    const result = await window.toolceo.invoke('long-screenshot:finish', composed.toDataURL('image/png'));
    if (result?.ok) return;
    if (result?.canceled) {
      setStatus('Save canceled · ready', 'active');
      setBusy(false);
      return;
    }
    throw new Error(result?.error || 'Could not save the screenshot.');
  } catch (error) {
    setStatus(error.message || 'Could not save the screenshot.', 'error');
    setBusy(false);
  }
}

captureButton.addEventListener('click', captureInitialOrScrollStep);
autoButton.addEventListener('click', toggleAutoScroll);
copyButton.addEventListener('click', copyCapture);
finishButton.addEventListener('click', finishCapture);
cancelButton.addEventListener('click', () => {
  autoRunning = false;
  window.toolceo.invoke('long-screenshot:abort-wait').catch(() => {});
  window.toolceo.invoke('long-screenshot:cancel');
});
