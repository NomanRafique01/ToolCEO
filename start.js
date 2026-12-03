const { spawn, execFileSync } = require('child_process');
const electron = require('electron');
const path = require('path');
const fs = require('fs');


const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

// Preserve downloaded/installed modules across `npm start` runs.
// Pass `--clean` (e.g. `npm start -- --clean`) if you want a fresh module reset.
const rawArgs = process.argv.slice(2);
const cleanRequested = rawArgs.includes('--clean');
if (cleanRequested) {
  env.TOOLCEO_CLEAN_ON_START = '1';
} else {
  delete env.TOOLCEO_CLEAN_ON_START;
  delete env.TOOLCEO_RESET_MODULES_ON_START;
}

const args = rawArgs.filter((arg) => arg !== '--clean');
if (args.length === 0) {
  args.push('.');
}

const child = spawn(electron, args, {
  stdio: 'inherit',
  windowsHide: false,
  env,
});

child.on('close', (code) => {
  process.exit(code ?? 0);
});
