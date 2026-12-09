/**
 * scripts/build.js
 * Wrapper around electron-builder to ensure TEMP and TMP point to the user's
 * AppData\Local\Temp directory on Windows, preventing makensis failure
 * (!include: could not find: "C:\Windows\TEMP\nstXXXX.tmp").
 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

if (process.platform === 'win32') {
  const userTemp = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Temp')
    : path.join(os.homedir(), 'AppData', 'Local', 'Temp');
  if (fs.existsSync(userTemp)) {
    process.env.TEMP = userTemp;
    process.env.TMP = userTemp;
  }
}

const args = process.argv.slice(2);
const builderArgs = args.length > 0 ? args : ['--win', '--x64'];

// Each build gets its own dist/<version>/ folder so releases do not pile up or
// overwrite one another. Clean any stale temporary unpack folders from previous runs.
const appVersion = require('../package.json').version;
const versionDist = path.join(__dirname, '..', 'dist', appVersion);
if (fs.existsSync(versionDist)) {
  const tmpStage = path.join(versionDist, 'win-unpacked.tmp');
  if (fs.existsSync(tmpStage)) {
    try {
      fs.rmSync(tmpStage, { recursive: true, force: true });
    } catch (_) {}
  }
}

if (!builderArgs.some((arg) => arg.includes('directories.output'))) {
  builderArgs.push(`--config.directories.output=dist/${appVersion}`);
}

// Ensure NSIS streams extracted filenames above the progress bar and runs
// customCheckAppRunning even when elevated via UAC_RunElevated (perMachine: false).
const installSectionPath = path.join(
  __dirname,
  '..',
  'node_modules',
  'app-builder-lib',
  'templates',
  'nsis',
  'installSection.nsh'
);
if (fs.existsSync(installSectionPath)) {
  let tpl = fs.readFileSync(installSectionPath, 'utf8');
  const updated = tpl
    .replace('SetDetailsPrint none', 'SetDetailsPrint textonly')
    .replace(
      /!else\r?\n\s*\$\{ifNot\}\s+\$\{UAC_IsInnerInstance\}\r?\n\s*!insertmacro CHECK_APP_RUNNING\r?\n\s*\$\{endif\}\r?\n!endif/,
      '!else\n  !insertmacro CHECK_APP_RUNNING\n!endif'
    );
  if (updated !== tpl) {
    fs.writeFileSync(installSectionPath, updated, 'utf8');
    console.log('[build] Enabled NSIS status text streaming & elevated app check in installSection.nsh');
  }
}

const electronBuilderCli = path.join(
  __dirname,
  '..',
  'node_modules',
  'electron-builder',
  'cli.js'
);

const child = spawn(process.execPath, [electronBuilderCli, ...builderArgs], {
  stdio: 'inherit',
  env: process.env,
});

child.on('close', (code) => {
  process.exit(code || 0);
});
