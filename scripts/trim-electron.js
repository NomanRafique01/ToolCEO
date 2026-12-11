/**
 * scripts/trim-electron.js
 * electron-builder afterPack hook. Removes files from the packaged app that
 * the app never uses, without changing any feature or app logic:
 *  - Chromium locale .pak files other than en-US (app UI is English-only).
 *  - WebGPU-only runtime DLLs (dxcompiler, dxil, vk_swiftshader, vulkan-1),
 *    which are only loaded when WebGPU is used. The app does not use WebGPU.
 *  - PyMuPDF C++ development headers/static libs (mupdf-devel).
 *  - better-sqlite3 build-time C/C++ sources and non-target-arch prebuilds.
 */

const fs = require('fs');
const path = require('path');

const KEEP_LOCALES = new Set(['en-US.pak', 'en-GB.pak']);

const WEBGPU_DLLS = [
  'dxcompiler.dll',
  'dxil.dll',
  'vk_swiftshader.dll',
  'vk_swiftshader_icd.json',
  'vulkan-1.dll',
];

module.exports = function trimElectron(context) {
  const appOutDir = context.appOutDir;
  let freed = 0;

  const walkSize = (dir) => {
    let total = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      total += entry.isDirectory() ? walkSize(p) : fs.statSync(p).size;
    }
    return total;
  };

  // 1. Prune locale packs
  const localesDir = path.join(appOutDir, 'locales');
  if (fs.existsSync(localesDir)) {
    for (const entry of fs.readdirSync(localesDir)) {
      const full = path.join(localesDir, entry);
      if (entry.endsWith('.pak') && !KEEP_LOCALES.has(entry)) {
        freed += fs.statSync(full).size;
        fs.rmSync(full, { force: true });
      }
    }
  }

  // 2. Remove WebGPU-only DLLs
  for (const name of WEBGPU_DLLS) {
    const full = path.join(appOutDir, name);
    if (fs.existsSync(full)) {
      freed += fs.statSync(full).size;
      fs.rmSync(full, { force: true });
    }
  }

  // 3. Remove C++ development headers/static libs from PyMuPDF (never used at runtime)
  const mupdfDevel = path.join(
    appOutDir,
    'resources',
    'engines',
    'python',
    'main_backend',
    '_internal',
    'pymupdf',
    'mupdf-devel'
  );
  if (fs.existsSync(mupdfDevel)) {
    freed += walkSize(mupdfDevel);
    fs.rmSync(mupdfDevel, { recursive: true, force: true });
  }

  // 4. Remove better-sqlite3 build-time C/C++ sources and non-target-arch prebuilds
  const sqliteDir = path.join(
    appOutDir,
    'resources',
    'app.asar.unpacked',
    'node_modules',
    'better-sqlite3'
  );
  if (fs.existsSync(sqliteDir)) {
    for (const sub of ['deps', 'src']) {
      const subDir = path.join(sqliteDir, sub);
      if (fs.existsSync(subDir)) {
        freed += walkSize(subDir);
        fs.rmSync(subDir, { recursive: true, force: true });
      }
    }

    const prebuildsDir = path.join(sqliteDir, 'prebuilds');
    if (fs.existsSync(prebuildsDir)) {
      // electron-builder Arch enum: 1 = x64, 3 = arm64, 0 = ia32
      const keepNode = context.arch === 3 ? 'win32-arm64.node' : 'win32-x64.node';
      for (const entry of fs.readdirSync(prebuildsDir)) {
        if (entry !== keepNode) {
          const p = path.join(prebuildsDir, entry);
          freed += fs.statSync(p).size;
          fs.rmSync(p, { force: true });
        }
      }
    }
  }

  const mb = (freed / (1024 * 1024)).toFixed(1);
  console.log(`[trim-electron] Removed ${mb} MB of unused Electron runtime files from ${path.basename(appOutDir)}`);
};
