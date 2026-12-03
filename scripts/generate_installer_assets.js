/**
 * scripts/generate_installer_assets.js
 * Generates 24-bit Windows BMP wizard assets for NSIS and Inno Setup
 * using ToolCEO's exact UI color palette from frontend/styles/base.css.
 */

const fs = require('fs');
const path = require('path');
const { Jimp } = require('jimp');

const ROOT = path.join(__dirname, '..');
const ICON_PATH = path.join(ROOT, 'assets', 'icon.png');

// Exact palette from frontend/styles/base.css
const BG_PRIMARY = [0x07, 0x14, 0x13]; // #071413
const BG_SIDEBAR = [0x0a, 0x1a, 0x18]; // #0a1a18
const BG_SURFACE = [0x0e, 0x22, 0x20]; // #0e2220
const BG_CARD    = [0x12, 0x2a, 0x27]; // #122a27
const ACCENT     = [0x00, 0xc4, 0xa7]; // #00C4A7

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(c1, c2, t) {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    Math.round(lerp(c1[0], c2[0], clamped)),
    Math.round(lerp(c1[1], c2[1], clamped)),
    Math.round(lerp(c1[2], c2[2], clamped)),
  ];
}

/**
 * Write a Jimp image as a standard 24-bit uncompressed Windows BMP.
 */
function writeBmp24(image, outPath) {
  const w = image.bitmap.width;
  const h = image.bitmap.height;
  const data = image.bitmap.data;

  const rowStride = Math.ceil((w * 3) / 4) * 4;
  const pixelDataSize = rowStride * h;
  const fileSize = 54 + pixelDataSize;
  const buf = Buffer.alloc(fileSize, 0);

  // BITMAPFILEHEADER (14 bytes)
  buf.write('BM', 0, 2, 'ascii');
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);

  // BITMAPINFOHEADER (40 bytes)
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(w, 18);
  buf.writeInt32LE(h, 22); // positive = bottom-up
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28); // 24 bpp
  buf.writeUInt32LE(0, 30); // BI_RGB
  buf.writeUInt32LE(pixelDataSize, 34);
  buf.writeInt32LE(2835, 38);
  buf.writeInt32LE(2835, 42);

  for (let y = 0; y < h; y++) {
    const srcY = h - 1 - y; // BMP is bottom-up
    const rowOffset = 54 + y * rowStride;
    for (let x = 0; x < w; x++) {
      const idx = (srcY * w + x) * 4;
      const dst = rowOffset + x * 3;
      buf[dst]     = data[idx + 2]; // B
      buf[dst + 1] = data[idx + 1]; // G
      buf[dst + 2] = data[idx];     // R
    }
  }

  const tmpPath = outPath + '.tmp';
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, outPath);
}

function fillTealBackdrop(img, { glowCx, glowCy, glowRadius, glowStrength = 0.22, rightEdgeAccent = false }) {
  const w = img.bitmap.width;
  const h = img.bitmap.height;
  const data = img.bitmap.data;

  for (let y = 0; y < h; y++) {
    const ty = h > 1 ? y / (h - 1) : 0;
    // Smooth vertical gradient: #071413 -> #0e2220 -> #0a1a18
    const base = ty < 0.45
      ? lerpColor(BG_PRIMARY, BG_SURFACE, ty / 0.45)
      : lerpColor(BG_SURFACE, BG_SIDEBAR, (ty - 0.45) / 0.55);

    for (let x = 0; x < w; x++) {
      let [r, g, b] = base;

      if (glowRadius > 0) {
        const dx = x - glowCx;
        const dy = y - glowCy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < glowRadius) {
          const falloff = Math.pow(1 - dist / glowRadius, 2.2) * glowStrength;
          r = Math.round(lerp(r, ACCENT[0], falloff));
          g = Math.round(lerp(g, ACCENT[1], falloff));
          b = Math.round(lerp(b, ACCENT[2], falloff));
        }
      }

      if (rightEdgeAccent && x === w - 1) {
        r = Math.round(lerp(r, ACCENT[0], 0.35));
        g = Math.round(lerp(g, ACCENT[1], 0.35));
        b = Math.round(lerp(b, ACCENT[2], 0.35));
      }

      const idx = (y * w + x) * 4;
      data[idx]     = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
}

async function main() {
  const icon = await Jimp.read(ICON_PATH);

  // 1. installer-sidebar.bmp (164 x 314)
  {
    const w = 164;
    const h = 314;
    const img = new Jimp({ width: w, height: h, color: 0x071413ff });
    fillTealBackdrop(img, {
      glowCx: w / 2,
      glowCy: 112,
      glowRadius: 96,
      glowStrength: 0.24,
      rightEdgeAccent: true,
    });
    const iconCopy = icon.clone().resize({ w: 108, h: 108 });
    img.composite(iconCopy, Math.round((w - 108) / 2), 58);
    const out = path.join(ROOT, 'assets', 'installer-sidebar.bmp');
    writeBmp24(img, out);
    console.log('Generated:', out);
  }

  // 2. installer-header.bmp (150 x 57)
  {
    const w = 150;
    const h = 57;
    const img = new Jimp({ width: w, height: h, color: 0x071413ff });
    fillTealBackdrop(img, {
      glowCx: w - 30,
      glowCy: h / 2,
      glowRadius: 48,
      glowStrength: 0.20,
      rightEdgeAccent: false,
    });
    const iconSize = 42;
    const iconCopy = icon.clone().resize({ w: iconSize, h: iconSize });
    img.composite(iconCopy, w - iconSize - 10, Math.round((h - iconSize) / 2));
    const out = path.join(ROOT, 'assets', 'installer-header.bmp');
    writeBmp24(img, out);
    console.log('Generated:', out);
  }

  // 3. installer-small.bmp (110 x 110)
  {
    const w = 110;
    const h = 110;
    const img = new Jimp({ width: w, height: h, color: 0x0a1a18ff });
    fillTealBackdrop(img, {
      glowCx: w / 2,
      glowCy: h / 2,
      glowRadius: 62,
      glowStrength: 0.22,
      rightEdgeAccent: false,
    });
    const iconSize = 84;
    const iconCopy = icon.clone().resize({ w: iconSize, h: iconSize });
    img.composite(iconCopy, Math.round((w - iconSize) / 2), Math.round((h - iconSize) / 2));
    const out = path.join(ROOT, 'assets', 'installer-small.bmp');
    writeBmp24(img, out);
    console.log('Generated:', out);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
