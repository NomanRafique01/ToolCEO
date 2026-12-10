const { spawn, execFileSync, execSync } = require('child_process');
const electron = require('electron');
const path = require('path');
const fs = require('fs');

// Run Phone Transfer cleanup script first
console.log('\n🧹 Running pre-start cleanup...\n');
try {
  execSync('node scripts/cleanup-phone-transfer.js', {
    stdio: 'inherit',
    windowsHide: false,
  });
} catch (err) {
  console.warn('⚠ Cleanup script had warnings, continuing...\n');
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

// Uninstall/reset all modules on every `npm start` run for clean dev testing.
const rawArgs = process.argv.slice(2);
env.TOOLCEO_CLEAN_ON_START = '1';
env.TOOLCEO_RESET_MODULES_ON_START = '1';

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
