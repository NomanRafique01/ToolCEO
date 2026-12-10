# Phone Transfer Auto-Cleanup

## What It Does

The `cleanup-phone-transfer.js` script automatically uninstalls the Phone Transfer feature every time you run `npm start` for development. This ensures you always start with a clean state for testing.

## What Gets Cleaned

1. **Firewall Rules**
   - Removes "ToolCEO Phone Transfer 2.0.2 Private"
   - Removes "ToolCEO Phone Transfer 2.0.2 Public"

2. **Installation Files**
   - Deletes `%APPDATA%\toolceo\features\phone-transfer\` directory
   - Removes all executables and configuration files

3. **Downloaded Packages**
   - Clears `%APPDATA%\toolceo\features\downloads\phone-transfer*.zip`
   - Frees up disk space (~17 MB per package)

## How It Works

The cleanup runs automatically in this sequence:

```
npm start
  └─> start.js
      ├─> scripts/cleanup-phone-transfer.js  (runs first)
      │   ├─> Remove firewall rules
      │   ├─> Delete installation directory
      │   └─> Clear download cache
      └─> Launch Electron with ToolCEO
```

## Console Output

You'll see this when you run `npm start`:

```
🧹 Running pre-start cleanup...

============================================================
Phone Transfer Cleanup
============================================================

📦 Phone Transfer detected - removing installation...

🔧 Removing firewall rules...
  ✓ Removed: ToolCEO Phone Transfer 2.0.2 Private
  ✓ Removed: ToolCEO Phone Transfer 2.0.2 Public

🗑️  Removing installation files...
  ✓ Feature directory removed

🗑️  Cleaning download cache...
  ✓ Removed: phone-transfer-feature-v2.0.2-win-x64.zip

============================================================
✓ Phone Transfer cleanup completed
  Development environment is clean and ready
============================================================
```

## Why This Is Useful

### For Development
- **Clean Testing**: Each `npm start` gives you a fresh environment
- **Consistent State**: No leftover files from previous sessions
- **Easy Debugging**: Issues won't carry over between runs
- **Faster Iteration**: No manual cleanup needed

### For Testing
- **Install Testing**: Test the full installation process every time
- **Firewall Testing**: Verify firewall rules are created correctly
- **Download Testing**: Test the download mechanism repeatedly
- **Uninstall Testing**: Ensures uninstall logic works

## Manual Cleanup

You can also run the cleanup manually without starting ToolCEO:

```bash
node scripts/cleanup-phone-transfer.js
```

This is useful for:
- Cleaning up after manual testing
- Troubleshooting installation issues
- Freeing disk space
- Resetting to a clean state

## Disabling Auto-Cleanup

If you want to disable auto-cleanup temporarily, comment out these lines in `start.js`:

```javascript
// Comment these lines to disable auto-cleanup
// console.log('\n🧹 Running pre-start cleanup...\n');
// try {
//   execSync('node scripts/cleanup-phone-transfer.js', {
//     stdio: 'inherit',
//     windowsHide: false,
//   });
// } catch (err) {
//   console.warn('⚠ Cleanup script had warnings, continuing...\n');
// }
```

## Troubleshooting

### "Permission denied" errors
- Some files might be locked by Windows
- The script tries multiple removal methods
- Usually safe to ignore these warnings
- ToolCEO will recreate files on next install

### Firewall rules not removed
- Requires Windows Firewall to be enabled
- May need administrator privileges
- Rules are removed silently if they don't exist

### Cleanup takes too long
- Large files (executables) need time to delete
- Usually completes in 1-2 seconds
- If it hangs, check for file locks (antivirus, etc.)

## Files Involved

```
start.js                           # Modified to run cleanup
scripts/cleanup-phone-transfer.js  # Cleanup logic
scripts/README-cleanup.md          # This file
```

## Technical Details

### Paths Cleaned
- Feature: `%APPDATA%\toolceo\features\phone-transfer\`
- Downloads: `%APPDATA%\toolceo\features\downloads\phone-transfer*.zip`

### Firewall Commands
```powershell
netsh advfirewall firewall delete rule name="ToolCEO Phone Transfer 2.0.2 Private"
netsh advfirewall firewall delete rule name="ToolCEO Phone Transfer 2.0.2 Public"
```

### Removal Methods
1. Try `rmdir /s /q` (Windows native)
2. Fall back to `fs.rmSync()` (Node.js)
3. Retry once with delay if both fail

## Safety

✅ **Safe Operations**
- Only removes Phone Transfer files
- Doesn't touch ToolCEO core files
- Doesn't affect other features
- Doesn't delete user data
- Won't break ToolCEO if cleanup fails

⚠️ **Warnings Are Normal**
- "Skipped: not found" = Rule already removed (OK)
- "Could not remove" = File locked (usually OK)
- Cleanup continues even if some steps fail

## Production

In production builds (`npm run build`):
- This cleanup is NOT included
- Users keep their Phone Transfer installation
- Only affects development with `npm start`

## Related Files

- **electron/main.js**: Phone Transfer installation logic
- **features/phone-transfer/**: Feature source code
- **features/phone-transfer/README.md**: User documentation
- **features/phone-transfer/TESTING.md**: Testing guide

---

**Note**: This cleanup is specifically for the Phone Transfer feature. Other features (Modules, Custom Tools, etc.) are unaffected.
