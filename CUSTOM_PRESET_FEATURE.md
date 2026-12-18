# Beat Lab - Custom Preset Feature

## Overview
Added a persistent "Custom" preset to the Beat Lab that automatically activates when users modify any preset's settings. The Custom preset saves all user adjustments to localStorage and persists across sessions.

## Features Implemented

### 1. Custom Preset Addition
- Added "Custom" as the first preset in the PRESETS list
- Custom preset appears as a chip alongside other presets (Slowed + Reverb, Nightcore, 8D, Lo-Fi, etc.)

### 2. Auto-Switch to Custom
When a user is working with any preset (8D, Lo-Fi, etc.) and modifies ANY of the following:
- **Any knob value** (Speed, Pitch, Reverb Size, Bass, Treble, etc.)
- **Bypass switches** (Time, Reverb, EQ, Space, Vibe, Output)
- **Limiter toggle**

The app will:
1. Automatically switch the active preset to "Custom"
2. Copy the current settings (from the modified preset) to Custom
3. Save these settings to localStorage
4. Update the UI to show "Custom" as the active preset chip

### 3. Persistent Storage
- Custom preset settings are saved to `localStorage` under the key `beatlab_custom_preset`
- Settings persist across:
  - App restarts
  - Different audio files
  - Browser sessions
- When user clicks the "Custom" chip, it loads the saved settings from localStorage

### 4. Automatic Value Copying
Example workflow:
1. User clicks "8D" preset → loads 8D settings (pan8d: 68, stereoWidth: 55, etc.)
2. User adjusts the pan8d knob from 68 to 75
3. App automatically:
   - Switches active preset to "Custom"
   - Saves the modified settings (pan8d: 75, stereoWidth: 55, etc.) to localStorage
   - Highlights "Custom" chip as active
4. User loads another audio file
5. User clicks "Custom" chip → loads the saved settings (pan8d: 75, stereoWidth: 55, etc.)

## Code Changes

### 1. Updated PRESETS Object
```javascript
const PRESETS = {
  'Custom': {
    // Custom preset loads from localStorage, starts with defaults if not saved
  },
  'Slowed + Reverb': { ... },
  'Nightcore': { ... },
  // ... other presets
};
```

### 2. Added localStorage Functions
```javascript
const CUSTOM_PRESET_KEY = 'beatlab_custom_preset';

function _loadCustomPreset() {
  // Loads Custom preset from localStorage
  // Returns DEFAULT_STATE() if nothing saved
}

function _saveCustomPreset(state) {
  // Saves current state to localStorage
}
```

### 3. Modified _applyKnobValue()
- Detects when user is in a non-Custom preset
- Auto-switches to Custom
- Saves state to localStorage

### 4. Updated Event Handlers
- **Preset chip click**: Special handling for Custom to load from localStorage
- **Bypass buttons**: Auto-switch to Custom and save
- **Limiter toggle**: Auto-switch to Custom and save

## User Experience

### Before Changes
- User modifies 8D preset knobs
- Preset chip becomes unselected
- Settings lost when switching to another preset or reloading

### After Changes
- User modifies 8D preset knobs
- Automatically switches to "Custom" preset chip (highlighted)
- Settings saved to Custom
- User can load different presets, then click "Custom" to get back to their saved settings
- Custom settings persist across app restarts

## Testing Checklist

- [ ] Custom preset chip appears first in the preset list
- [ ] Modifying any knob in 8D preset switches to Custom
- [ ] Modifying any knob in Lo-Fi preset switches to Custom
- [ ] Modifying bypass switches in any preset switches to Custom
- [ ] Modifying limiter toggle in any preset switches to Custom
- [ ] Custom settings are saved to localStorage
- [ ] Closing and reopening the app preserves Custom settings
- [ ] Loading a new audio file preserves Custom settings
- [ ] Clicking Custom chip loads the saved settings
- [ ] Custom chip shows as active (highlighted) when selected
- [ ] Reset All button clears settings but doesn't affect saved Custom preset
- [ ] All other presets still work normally

## Browser Compatibility
- Uses localStorage API (supported in all modern browsers)
- Graceful fallback if localStorage is unavailable (logs warning, continues without persistence)

## Future Enhancements (Optional)
- Add "Save Current to Custom" button for explicit saving
- Allow multiple custom preset slots (Custom 1, Custom 2, Custom 3)
- Export/Import custom presets as separate JSON files
- Visual indicator showing "Auto-saved to Custom" notification
