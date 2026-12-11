/**
 * Cleanup Phone Transfer Feature
 * Automatically uninstalls Phone Transfer feature before development start
 * Ensures clean state for testing
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const IS_WIN = process.platform === 'win32';

// ANSI colors for console output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
};

function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function getPhoneTransferPaths() {
  const appDataDir = process.env.APPDATA || path.join(process.env.USERPROFILE, 'AppData', 'Roaming');
  const featureDir = path.join(appDataDir, 'toolceo', 'features', 'phone-transfer');
  const downloadsDir = path.join(appDataDir, 'toolceo', 'features', 'downloads');
  
  return {
    featureDir,
    downloadsDir,
    stateFile: path.join(featureDir, 'install-state.json'),
    helperExe: path.join(featureDir, 'ToolCEO Phone Transfer Setup.exe'),
  };
}

function removeFirewallRules() {
  if (!IS_WIN) return;
  
  log('\n🔧 Removing firewall rules...', 'yellow');
  
  const rules = [
    'ToolCEO Phone Transfer 2.0.2 Private',
    'ToolCEO Phone Transfer 2.0.2 Public',
  ];
  
  for (const ruleName of rules) {
    try {
      execSync(`netsh advfirewall firewall delete rule name="${ruleName}"`, {
        stdio: 'ignore',
        windowsHide: true,
      });
      log(`  ✓ Removed: ${ruleName}`, 'green');
    } catch (err) {
      // Rule might not exist, that's OK
      log(`  - Skipped: ${ruleName} (not found)`, 'cyan');
    }
  }
}

function removeDirectory(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return false;
  }
  
  try {
    // On Windows, try using rmdir /s /q for stubborn directories
    if (IS_WIN) {
      try {
        execSync(`rmdir /s /q "${dirPath}"`, { 
          stdio: 'ignore',
          windowsHide: true,
        });
        return true;
      } catch (winErr) {
        // If rmdir fails, fall back to fs.rmSync
      }
    }
    
    fs.rmSync(dirPath, { recursive: true, force: true });
    return true;
  } catch (err) {
    // Try one more time with a small delay
    try {
      setTimeout(() => {}, 100);
      fs.rmSync(dirPath, { recursive: true, force: true });
      return true;
    } catch (retryErr) {
      log(`  ⚠ Warning: Could not remove ${dirPath}: ${retryErr.message}`, 'yellow');
      return false;
    }
  }
}

function cleanupPhoneTransfer() {
  log('\n' + '='.repeat(60), 'bright');
  log('Phone Transfer Cleanup', 'cyan');
  log('='.repeat(60), 'bright');
  
  const paths = getPhoneTransferPaths();
  let cleanedSomething = false;
  
  // Check if Phone Transfer is installed
  const isInstalled = fs.existsSync(paths.stateFile);
  
  if (isInstalled) {
    log('\n📦 Phone Transfer detected - removing installation...', 'yellow');
    
    // Remove firewall rules first
    removeFirewallRules();
    
    // Remove feature directory
    log('\n🗑️  Removing installation files...', 'yellow');
    if (removeDirectory(paths.featureDir)) {
      log('  ✓ Feature directory removed', 'green');
      cleanedSomething = true;
    }
  } else {
    log('\n✓ Phone Transfer not installed', 'green');
  }
  
  // Remove any downloaded packages
  if (fs.existsSync(paths.downloadsDir)) {
    log('\n🗑️  Cleaning download cache...', 'yellow');
    const files = fs.readdirSync(paths.downloadsDir).filter(f => f.startsWith('phone-transfer'));
    
    if (files.length > 0) {
      for (const file of files) {
        const filePath = path.join(paths.downloadsDir, file);
        try {
          fs.unlinkSync(filePath);
          log(`  ✓ Removed: ${file}`, 'green');
          cleanedSomething = true;
        } catch (err) {
          log(`  ⚠ Could not remove: ${file}`, 'yellow');
        }
      }
    } else {
      log('  - No downloaded packages found', 'cyan');
    }
  }
  
  // Summary
  log('\n' + '='.repeat(60), 'bright');
  if (cleanedSomething) {
    log('✓ Phone Transfer cleanup completed', 'green');
    log('  Development environment is clean and ready', 'cyan');
  } else {
    log('✓ No cleanup needed - environment already clean', 'green');
  }
  log('='.repeat(60) + '\n', 'bright');
}

// Run cleanup
try {
  cleanupPhoneTransfer();
} catch (err) {
  log('\n❌ Cleanup failed:', 'red');
  log(`   ${err.message}`, 'red');
  log('\n⚠ Continuing anyway...\n', 'yellow');
  // Don't fail the start process, just warn
  process.exit(0);
}
