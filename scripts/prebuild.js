/**
 * scripts/prebuild.js
 * Runs automatically prior to 'npm run build'.
 * 1. Resets modules.json so all modules are strictly "not_installed".
 * 2. Generates build-info.json with a unique build ID and timestamp.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const rootDir = path.join(__dirname, '..');
const modulesJsonPath = path.join(rootDir, 'modules.json');
const buildInfoRootPath = path.join(rootDir, 'build-info.json');
const buildInfoFrontendPath = path.join(rootDir, 'frontend', 'build-info.json');

console.log('[prebuild] Preparing clean build environment...');

// Rebuild the frozen backend if missing, explicitly requested, or if backend sources are newer than the executable
const backendExePath = path.join(rootDir, 'engines', 'python', 'main_backend.exe');

function shouldRebuildBackend() {
  if (!fs.existsSync(backendExePath)) return true;
  if (process.env.REBUILD_BACKEND === '1') return true;

  try {
    const exeMtime = fs.statSync(backendExePath).mtimeMs;
    const sourcesToCheck = [
      path.join(rootDir, 'backend', 'main.py'),
      path.join(rootDir, 'backend', 'main_backend.py'),
      path.join(rootDir, 'backend', 'main_backend.spec'),
      path.join(rootDir, 'backend', 'routers'),
      path.join(rootDir, 'backend', 'tools'),
      path.join(rootDir, 'frontend', 'mobile'),
    ];

    function isAnyNewer(p) {
      if (!fs.existsSync(p)) return false;
      const s = fs.statSync(p);
      if (s.mtimeMs > exeMtime) return true;
      if (s.isDirectory()) {
        const files = fs.readdirSync(p);
        for (const file of files) {
          if (isAnyNewer(path.join(p, file))) return true;
        }
      }
      return false;
    }

    return sourcesToCheck.some(isAnyNewer);
  } catch (_) {
    return false;
  }
}

if (shouldRebuildBackend()) {
  try {
    console.log('[prebuild] Backend sources changed or executable missing — compiling fresh backend binary...');
    const backendBuildScript = path.join(rootDir, 'scripts', 'build_backend.js');
    const result = spawnSync(process.execPath, [backendBuildScript], {
      cwd: rootDir,
      stdio: 'inherit',
      shell: false,
    });

    if (result.status !== 0) {
      process.exit(result.status || 1);
    }
  } catch (err) {
    console.error('[prebuild] Error rebuilding Python backend:', err.message);
    process.exit(1);
  }
}

// 0. Regenerate all application icons, multi-res ICOs, and Microsoft Store / MSIX tile assets.
try {
  const iconScript = path.join(rootDir, 'scripts', 'generate_app_icons.js');
  const result = spawnSync(process.execPath, [iconScript], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: false,
  });

  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
} catch (err) {
  console.error('[prebuild] Error generating application icons:', err.message);
  process.exit(1);
}

// 1. Reset modules.json
try {
  if (fs.existsSync(modulesJsonPath)) {
    const raw = fs.readFileSync(modulesJsonPath, 'utf8');
    const data = JSON.parse(raw);
    if (data && data.modules) {
      for (const key of Object.keys(data.modules)) {
        data.modules[key].status = 'not_installed';
      }
      fs.writeFileSync(modulesJsonPath, JSON.stringify(data, null, 2), 'utf8');
      console.log('[prebuild] ✓ modules.json reset: all modules set to "not_installed".');
    }
  }
} catch (err) {
  console.error('[prebuild] ⚠ Error resetting modules.json:', err.message);
}

// 2. Generate unique build-info.json
try {
  const buildInfo = {
    buildId: `build-${Date.now()}`,
    buildTimestamp: Date.now(),
    buildDate: new Date().toISOString(),
  };
  const jsonContent = JSON.stringify(buildInfo, null, 2);
  fs.writeFileSync(buildInfoRootPath, jsonContent, 'utf8');
  fs.writeFileSync(buildInfoFrontendPath, jsonContent, 'utf8');
  console.log(`[prebuild] ✓ build-info.json generated with buildId: ${buildInfo.buildId}`);
} catch (err) {
  console.error('[prebuild] ⚠ Error creating build-info.json:', err.message);
}

// 3. Clear recent history and conversion database (local dev & system app data)
try {
  console.log('[prebuild] Clearing recent history and conversion databases...');
  let Database = null;
  try {
    Database = require('better-sqlite3');
  } catch (_) {}

  const os = require('os');
  const targetDirs = [];

  // Windows AppData
  if (process.env.APPDATA) {
    targetDirs.push(path.join(process.env.APPDATA, 'ToolCEO'));
    targetDirs.push(path.join(process.env.APPDATA, 'toolceo'));
  }
  if (process.env.LOCALAPPDATA) {
    targetDirs.push(path.join(process.env.LOCALAPPDATA, 'ToolCEO'));
    targetDirs.push(path.join(process.env.LOCALAPPDATA, 'toolceo'));
  }

  // macOS / Linux
  targetDirs.push(path.join(os.homedir(), 'Library', 'Application Support', 'ToolCEO'));
  targetDirs.push(path.join(os.homedir(), 'Library', 'Application Support', 'toolceo'));
  targetDirs.push(path.join(os.homedir(), '.config', 'ToolCEO'));
  targetDirs.push(path.join(os.homedir(), '.config', 'toolceo'));

  // Project root / electron dirs
  targetDirs.push(rootDir);
  targetDirs.push(path.join(rootDir, 'electron'));

  for (const dir of targetDirs) {
    if (!fs.existsSync(dir)) continue;

    const dbFiles = ['toolceo_history.db', 'toolceo_history.db-wal', 'toolceo_history.db-shm'];
    const dbPath = path.join(dir, 'toolceo_history.db');

    // First, wipe rows and auto-increment sequence via better-sqlite3 if available
    if (Database && fs.existsSync(dbPath)) {
      try {
        const db = new Database(dbPath);
        try {
          db.prepare('DELETE FROM conversions').run();
          try { db.prepare("DELETE FROM sqlite_sequence WHERE name = 'conversions'").run(); } catch (_) {}
          try { db.pragma('vacuum'); } catch (_) {}
          console.log(`[prebuild] ✓ Wiped conversion history records in: ${dbPath}`);
        } finally {
          db.close();
        }
      } catch (dbErr) {
        // May be locked or table not yet created
      }
    }

    // Next, attempt to unlink the DB files cleanly
    for (const f of dbFiles) {
      const p = path.join(dir, f);
      if (fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
          console.log(`[prebuild] ✓ Removed database file: ${p}`);
        } catch (unlinkErr) {
          // File might be locked if dev app is running; records were wiped via SQL above
        }
      }
    }

    // Remove last_installed_build.json marker so new build runs clean install logic
    const marker = path.join(dir, 'last_installed_build.json');
    if (fs.existsSync(marker)) {
      try {
        fs.unlinkSync(marker);
        console.log(`[prebuild] ✓ Removed build marker: ${marker}`);
      } catch (_) {}
    }
  }
} catch (err) {
  console.error('[prebuild] ⚠ Error clearing history databases:', err.message);
}

// 4. Uninstall/clean downloaded modules and persistent module archives for a clean build
try {
  console.log('[prebuild] Cleaning all installed and downloaded modules for clean build...');
  const moduleDirs = [];
  if (process.env.APPDATA) {
    moduleDirs.push(path.join(process.env.APPDATA, 'toolceo', 'modules'));
    moduleDirs.push(path.join(process.env.APPDATA, 'ToolCEO', 'modules'));
  }
  if (process.env.LOCALAPPDATA) {
    moduleDirs.push(path.join(process.env.LOCALAPPDATA, 'toolceo', 'modules'));
    moduleDirs.push(path.join(process.env.LOCALAPPDATA, 'ToolCEO', 'modules'));
  }

  for (const mDir of moduleDirs) {
    if (fs.existsSync(mDir)) {
      try {
        fs.rmSync(mDir, { recursive: true, force: true });
        console.log(`[prebuild] ✓ Removed downloaded module cache: ${mDir}`);
      } catch (e) {
        console.warn(`[prebuild] ⚠ Could not remove ${mDir}:`, e.message);
      }
    }
  }

} catch (modErr) {
  console.error('[prebuild] ⚠ Error cleaning modules:', modErr.message);
}

// 5. Ensure main_backend.exe exists and is up-to-date with backend/ sources
try {
  const onedirExe = path.join(rootDir, 'engines', 'python', 'main_backend', 'main_backend.exe');
  const onefileExe = path.join(rootDir, 'engines', 'python', 'main_backend.exe');
  const activeExe = fs.existsSync(onedirExe) ? onedirExe : (fs.existsSync(onefileExe) ? onefileExe : null);

  let backendStale = !activeExe || process.env.REBUILD_BACKEND === '1';
  if (!backendStale && activeExe) {
    const exeMtime = fs.statSync(activeExe).mtimeMs;
    const backendRoot = path.join(rootDir, 'backend');
    const skipDirs = new Set(['venv', 'build', '__pycache__', '.pytest_cache']);
    const checkDir = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (!skipDirs.has(entry.name) && checkDir(path.join(dir, entry.name))) return true;
        } else if (entry.name.endsWith('.py')) {
          if (fs.statSync(path.join(dir, entry.name)).mtimeMs > exeMtime) return true;
        }
      }
      return false;
    };
    backendStale = checkDir(backendRoot);
  }

  if (backendStale) {
    console.log('[prebuild] Building main_backend (--onedir)...');
    const buildBackendScript = path.join(rootDir, 'scripts', 'build_backend.js');
    const bRes = spawnSync(process.execPath, [buildBackendScript], { stdio: 'inherit' });
    if (bRes.status !== 0) {
      console.error('[prebuild] ⚠ Error building main_backend.exe');
    }
  }
} catch (bErr) {
  console.warn('[prebuild] ⚠ Could not build backend:', bErr.message);
}

// 6. Ensure standalone micro-extractor (bin/7z.exe, bin/7z.dll) is present
try {
  const binDir = path.join(rootDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const vendor7z = path.join(rootDir, 'node_modules', 'electron-winstaller', 'vendor');
  const target7zExe = path.join(binDir, '7z.exe');
  const target7zDll = path.join(binDir, '7z.dll');
  if (!fs.existsSync(target7zExe) && fs.existsSync(path.join(vendor7z, '7z.exe'))) {
    fs.copyFileSync(path.join(vendor7z, '7z.exe'), target7zExe);
    console.log('[prebuild] ✓ Copied standalone 7z.exe to bin/');
  }
  if (!fs.existsSync(target7zDll) && fs.existsSync(path.join(vendor7z, '7z.dll'))) {
    fs.copyFileSync(path.join(vendor7z, '7z.dll'), target7zDll);
    console.log('[prebuild] ✓ Copied standalone 7z.dll to bin/');
  }
} catch (zErr) {
  console.warn('[prebuild] ⚠ Could not sync standalone 7z binaries:', zErr.message);
}

console.log('[prebuild] Ready for packaging.');


