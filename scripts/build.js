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
const rootDir = path.join(__dirname, '..');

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

// Never reuse a previous appOutDir: Windows cannot remove its files while a
// ToolCEO instance launched from that directory is still running.
const outputOverride = builderArgs.some((arg) => arg.startsWith('--config.directories.output'));
if (!outputOverride) {
  let version = '3.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    if (pkg && pkg.version) version = pkg.version;
  } catch (_) {}
  const folderName = `featurephone-v${version}`;
  const buildOutput = path.join(rootDir, 'dist', folderName);
  builderArgs.push(`--config.directories.output=${buildOutput}`);
  console.log(`[build] Writing artifacts to ${buildOutput}`);
}

// Ensure NSIS suppresses per-file extraction flicker while running
// customCheckAppRunning even when elevated via UAC_RunElevated (perMachine: false).
const installSectionPath = path.join(
  rootDir,
  'node_modules',
  'app-builder-lib',
  'templates',
  'nsis',
  'installSection.nsh'
);
if (fs.existsSync(installSectionPath)) {
  let tpl = fs.readFileSync(installSectionPath, 'utf8');
  const updated = tpl
    .replace('SetDetailsPrint textonly', 'SetDetailsPrint none')
    .replace(
      /!else\r?\n\s*\$\{ifNot\}\s+\$\{UAC_IsInnerInstance\}\r?\n\s*!insertmacro CHECK_APP_RUNNING\r?\n\s*\$\{endif\}\r?\n!endif/,
      '!else\n  !insertmacro CHECK_APP_RUNNING\n!endif'
    );
  if (updated !== tpl) {
    fs.writeFileSync(installSectionPath, updated, 'utf8');
    console.log('[build] Configured clean NSIS status streaming & elevated app check in installSection.nsh');
  }
}

// Replace single-dump File /r "${APP_BUILD_DIR}\*.*" with clean, non-blinking
// stage-by-stage extraction milestones in include/installer.nsh.
const includeInstallerPath = path.join(
  __dirname,
  '..',
  'node_modules',
  'app-builder-lib',
  'templates',
  'nsis',
  'include',
  'installer.nsh'
);
if (fs.existsSync(includeInstallerPath)) {
  let incTpl = fs.readFileSync(includeInstallerPath, 'utf8');
  const rawExtract = '    File /r "${APP_BUILD_DIR}\\*.*"';
  const stagedExtract = [
    '    SetDetailsPrint textonly',
    '    DetailPrint "Installing ToolCEO core application..."',
    '    SetDetailsPrint none',
    '    SetOutPath "$INSTDIR"',
    '    File /r /x "resources" "${APP_BUILD_DIR}\\*.*"',
    '    SetDetailsPrint textonly',
    '    DetailPrint "Installing application resources..."',
    '    SetDetailsPrint none',
    '    SetOutPath "$INSTDIR\\resources"',
    '    File /r /x "engines" "${APP_BUILD_DIR}\\resources\\*.*"',
    '    SetDetailsPrint textonly',
    '    DetailPrint "Installing offline conversion engine..."',
    '    SetDetailsPrint none',
    '    SetOutPath "$INSTDIR\\resources\\engines"',
    '    File /r "${APP_BUILD_DIR}\\resources\\engines\\*.*"',
    '    SetOutPath "$INSTDIR"',
  ].join('\n');
  if (incTpl.includes(rawExtract)) {
    incTpl = incTpl.replace(rawExtract, stagedExtract);
    fs.writeFileSync(includeInstallerPath, incTpl, 'utf8');
    console.log('[build] Enabled staged non-blinking file extraction in include/installer.nsh');
  }
}

const electronBuilderCli = path.join(
  rootDir,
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
