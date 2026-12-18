# Audio Tools Drop Zone Blocking

## Issue
When an audio file was loaded in audio tools (Audio Convert, Audio Trimmer, Beat Lab, Audio Recorder), users could still:
- Click the drop zone to select another file
- Drag and drop a new file
- Paste a new file from clipboard

This was inconsistent with other tools (PDF, Image, Archive) that properly block the drop zone when a file is loaded.

## Root Cause
The drop zone blocking logic in `frontend/scripts/dropzone.js` was missing checks for audio-specific CSS classes:
- `dz-has-ebook-thumb` - Used by Audio Convert, Audio Trimmer, and Beat Lab
- `dz-has-recorder` - Used by Audio Recorder

## Solution
Added the missing CSS class checks to the drop zone blocking logic in two locations:

### 1. Paste Handler (Line ~2066)
Added checks to prevent pasting when audio files are loaded:
```javascript
dropZone.classList.contains('dz-has-ebook-thumb') ||
dropZone.classList.contains('dz-has-recorder') ||
```

### 2. Click/Drop Handler (Line ~2411)
Added checks to prevent clicking or dropping when audio files are loaded:
```javascript
dropZone.classList.contains('dz-has-ebook-thumb') ||
dropZone.classList.contains('dz-has-recorder') ||
```

Also added `.dz-ebook-thumb-wrap` to the `querySelector` check for consistency.

## Files Modified
- `frontend/scripts/dropzone.js` - Added audio tool blocking checks

## Affected Audio Tools
✅ **Audio Convert** (`audio_convert.js`)
- Uses `dz-has-ebook-thumb` class
- Now properly blocks drop zone when file is loaded

✅ **Audio Trimmer** (`audio_trimmer.js`)
- Uses `dz-has-ebook-thumb` class
- Now properly blocks drop zone when file is loaded

✅ **Beat Lab** (`beat_lab.js`)
- Uses `dz-has-ebook-thumb` class
- Now properly blocks drop zone when file is loaded

✅ **Audio Recorder** (`audio_recorder.js`)
- Uses `dz-has-recorder` class
- Now properly blocks drop zone when recording UI is active

✅ **Audio Compressor** (`audio_compressor.js`)
- Already working (uses `dz-has-audio-compress-thumb`, which was already in the check)

## Testing Checklist
- [ ] Load an audio file in Audio Convert → try to drop another file → should be blocked
- [ ] Load an audio file in Audio Trimmer → try to click drop zone → should be blocked
- [ ] Load an audio file in Beat Lab → try to paste a file → should be blocked
- [ ] Open Audio Recorder → try to drop a file → should be blocked
- [ ] Load an audio file → remove it via "X" button → drop zone should become active again
- [ ] Load an audio file in Audio Compressor → verify it still blocks (regression test)

## User Experience

### Before Fix
1. User loads `song.mp3` in Beat Lab
2. User accidentally drops `document.pdf` on the drop zone
3. App tries to load PDF as audio → error or unexpected behavior

### After Fix
1. User loads `song.mp3` in Beat Lab
2. Drop zone is locked (no click, drag, or paste works)
3. User must click the "Remove file" (X) button first
4. Drop zone unlocks and can accept new files

## Consistency with Other Tools
This fix brings audio tools in line with existing blocking behavior in:
- **PDF Tools** - Use `dz-has-thumb`, `dz-has-compress-thumb`, `dz-has-encrypt-thumb`
- **Image Tools** - Use `dz-has-img-preview`, `dz-has-imgcmp-thumbs`
- **Archive Tools** - Use `dz-has-archive-thumbs`, `dz-has-arc-conv-thumb`
- **Document Tools** - Use `dz-has-docx-thumb`, `dz-has-xlsx-thumb`, etc.

All tools now follow the same pattern: once a file is loaded, the drop zone is locked until the user explicitly removes the file.
