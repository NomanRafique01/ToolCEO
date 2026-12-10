# GitHub Release Update Instructions

## Problem
The Phone Transfer mobile page shows "This site can't be reached" because the GitHub release has the old version without bundled assets.

## Solution

### 1. Upload New ZIP to GitHub

**Repository:** https://github.com/NomanRafique01/ToolCEO_Modules

**Release:** v1.0.0 (or create new release)

**File to Upload:**
- Path: `C:\Users\pc\Desktop\My Projects\ToolCEO\phone-transfer-feature-v2.0.2-win-x64.zip`
- Size: 18.09 MB
- SHA-256: `cab79f48a664753dfba7b29f8369e1875b64628e5550b7ef0336449606a100c2`

### Steps:
1. Go to https://github.com/NomanRafique01/ToolCEO_Modules/releases
2. Click on release `v1.0.0` → Edit release
3. Delete the old `phone-transfer-feature-v2.0.2-win-x64.zip` (if exists)
4. Upload the new ZIP file from the path above
5. Click "Update release"

### 2. Test Installation

After uploading:
1. Open ToolCEO app
2. Go to Features menu
3. Uninstall Phone Transfer (if installed)
4. Reinstall Phone Transfer (downloads new version from GitHub)
5. Click "Start Transfer"
6. Scan QR code from phone
7. Mobile page should load with dark green theme

## What Changed

The new ZIP includes:
- ✅ Bundled frontend/mobile/mobile_upload.css inside PhoneTransferHost.exe
- ✅ Bundled frontend/mobile/mobile_upload.js inside PhoneTransferHost.exe
- ✅ Bundled assets/icon.png inside PhoneTransferHost.exe
- ✅ Updated mobile_upload.py with v3.0.1 dark green theme

## Files Changed in This Repository (Already Committed)

- `backend/routers/mobile_upload.py` - v3.0.1 version
- `frontend/mobile/mobile_upload.css` - v3.0.1 version
- `frontend/mobile/mobile_upload.js` - v3.0.1 version
- `features/phone-transfer/build.py` - Added --add-data flags
- `electron/main.js` - Updated SHA-256

Commits:
- 8c2d70f3 - Sync Phone Transfer mobile page theme with version_v3.0.1
- 94299609 - Fix Phone Transfer mobile page by bundling frontend assets
