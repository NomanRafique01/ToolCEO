/**
 * scripts/build-server.js
 * Compiles server/entrypoint.py into engines/python/main_backend.exe using PyInstaller.
 */

const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const rootDir = path.join(__dirname, '..');
const serverDir = path.join(rootDir, 'server');
const distDir = path.join(rootDir, 'engines', 'python');
const pythonPath = path.join(serverDir, 'venv', 'Scripts', 'python.exe');

if (!fs.existsSync(pythonPath)) {
  console.error('[build_backend] Error: Python venv not found at:', pythonPath);
  process.exit(1);
}

if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

console.log('[build_backend] Building main_backend (--onedir, zero temp extraction) with PyInstaller...');

// Remove legacy --onefile binary if present so it is not packaged alongside --onedir
const legacyOnefileExe = path.join(distDir, 'main_backend.exe');
if (fs.existsSync(legacyOnefileExe)) {
  try { fs.unlinkSync(legacyOnefileExe); } catch (_) {}
}

const args = [
  '-m', 'PyInstaller',
  '--clean',
  '--noconfirm',
  '--onedir',
  '--noconsole',
  '--name', 'main_backend',
  '--distpath', distDir,
  '--workpath', path.join(serverDir, 'build'),
  '--specpath', serverDir,
  '--paths', serverDir,
  '--collect-all', 'uvicorn',
  '--collect-all', 'fastapi',
  '--collect-all', 'starlette',
  '--collect-all', 'pydantic',
  '--collect-all', 'pikepdf',
  '--collect-all', 'fitz',
  '--collect-all', 'pymupdf',
  '--collect-all', 'pdfplumber',
  '--collect-all', 'pdfminer',
  '--collect-all', 'PIL',
  '--collect-all', 'openpyxl',
  '--collect-all', 'pandas',
  '--collect-all', 'docx',
  '--collect-all', 'pptx',
  '--collect-all', 'pycdlib',
  '--collect-all', 'pytesseract',
  '--collect-all', 'bs4',
  '--collect-all', 'soupsieve',
  '--collect-all', 'lxml',
  '--collect-all', 'fontTools',
  '--collect-all', 'cryptography',
  '--collect-all', 'multipart',
  '--collect-all', 'python_multipart',
  '--hidden-import', 'main',
  '--hidden-import', 'routers',
  '--hidden-import', 'routers.mobile_upload',
  '--hidden-import', 'tools',
  '--hidden-import', 'asyncio.proactor_events',
  '--add-data', `${path.join(rootDir, 'renderer', 'mobile')}${path.delimiter}renderer/mobile`,
  '--add-data', `${path.join(rootDir, 'assets', 'icon.png')}${path.delimiter}assets`,
  'entrypoint.py',
];

const result = spawnSync(pythonPath, args, {
  cwd: serverDir,
  stdio: 'inherit',
  shell: false,
});

if (result.status !== 0) {
  console.error('[build_backend] PyInstaller build failed with code:', result.status);
  process.exit(result.status || 1);
}

const targetExe = path.join(distDir, 'main_backend', 'main_backend.exe');
if (fs.existsSync(targetExe)) {
  const stat = fs.statSync(targetExe);
  console.log(`[build_backend] ✓ Successfully created ${targetExe} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
} else {
  console.error('[build_backend] Output executable not found at:', targetExe);
  process.exit(1);
}
