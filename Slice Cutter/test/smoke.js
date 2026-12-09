const sharp = require('sharp');
const { start } = require('../server/index');

function circle(width, height, cx, cy, radius, color, background) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const fill = dx * dx + dy * dy <= radius * radius ? color : background;
      data[i] = fill[0];
      data[i + 1] = fill[1];
      data[i + 2] = fill[2];
      data[i + 3] = fill[3];
    }
  }
  return data;
}

async function main() {
  const server = await start(0);
  const base = server.url;
  try {
    const raw = circle(220, 180, 70, 90, 36, [220, 30, 30, 255], [245, 245, 245, 255]);
    raw[(20 * 220 + 20) * 4 + 3] = 0;
    const png = await sharp(raw, { raw: { width: 220, height: 180, channels: 4 } }).png().toBuffer();
    const form = new FormData();
    form.append('image', new Blob([png], { type: 'image/png' }), 'sample.png');
    const uploaded = await fetch(`${base}/api/session`, { method: 'POST', body: form });
    const session = await uploaded.json();
    if (!uploaded.ok) throw new Error(JSON.stringify(session));

    const crop = await fetch(`${base}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: session.sessionId, mode: 'rectangular-crop', x: 10, y: 15, width: 40, height: 25 }),
    });
    if (!crop.ok) throw new Error(await crop.text());
    const cropPng = Buffer.from(await crop.arrayBuffer());
    const cropMeta = await sharp(cropPng).metadata();
    if (cropMeta.width !== 40 || cropMeta.height !== 25 || !cropMeta.hasAlpha) {
      throw new Error(`bad crop ${cropMeta.width}x${cropMeta.height}`);
    }

    console.log(`smoke ok crop ${cropMeta.width}x${cropMeta.height}`);
  } finally {
    await new Promise((resolve) => server.server.close(resolve));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
