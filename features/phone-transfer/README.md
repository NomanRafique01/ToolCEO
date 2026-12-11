# ToolCEO Phone Transfer 2.0.2

Optional Windows x64 feature package for ToolCEO 2.0.2.

## What is Phone Transfer?

Phone Transfer allows you to send files wirelessly from your phone to your desktop ToolCEO application. After installation, you can:

1. Generate a QR code in ToolCEO
2. Scan it with your phone's camera
3. Upload files from your phone
4. Files appear instantly in your desktop workspace

## System Requirements

- **Operating System**: Windows x64 only
- **ToolCEO Version**: 2.0.2
- **Network**: Your phone and PC must be on the same Wi-Fi network
- **Firewall**: Requires one-time administrator approval to allow network access

## Installation

1. **Close ToolCEO** completely before installation
2. **Download the feature** from within ToolCEO's settings or from the official repository
3. **Run the installer** - ToolCEO will extract files to:
   ```
   %APPDATA%\toolceo\features\phone-transfer\
   ```
4. **Approve firewall access** when prompted:
   - Windows will show a UAC dialog requesting administrator permission
   - This creates two firewall rules for TCP port 8766 (LocalSubnet only)
   - Rules are restricted to Private and Public network profiles
5. **Restart ToolCEO**
6. The **"From Phone"** button will now be active in supported tools

## How It Works

### Desktop Side (127.0.0.1)
- ToolCEO's main backend remains bound to `127.0.0.1` (localhost only)
- No external network access to your main application

### Phone Transfer Gateway (LAN)
- A separate lightweight host (`PhoneTransferHost.exe`) listens on your local network
- Only exposes the mobile upload page and transfer API endpoints
- Proxies approved requests to your local backend
- Automatically starts with ToolCEO

### Security Features
- **No external internet access** - works only on your local Wi-Fi
- **Session-based** - each QR code is a unique, time-limited session
- **Restricted endpoints** - only file transfer APIs are exposed
- **Firewall rules** - restricted to LocalSubnet only
- **No persistent connections** - sessions expire after 15 minutes

## Using Phone Transfer

1. **Open a compatible tool** in ToolCEO (e.g., Images to PDF, Compress Images)
2. **Click "From Phone"** button
3. **Scan the QR code** with your phone's camera app
4. **Select files** on your phone
5. **Tap "Send to Desktop"**
6. **Files appear** instantly in your ToolCEO workspace

## Troubleshooting

### "Phone Transfer not installed" error
- Make sure you completed the installation steps above
- Check that firewall rules were approved (re-run the installer if needed)
- Restart ToolCEO

### QR code doesn't load on phone
- Verify your phone and PC are on the **same Wi-Fi network**
- Check that your Wi-Fi isn't using **AP isolation** (common on guest networks)
- Try disabling VPN on either device
- Make sure Windows Firewall isn't blocking port 8766

### Files don't transfer
- Check the network connection status indicator on the mobile page
- Ensure ToolCEO is still running on your desktop
- Try closing and reopening the mobile page
- Check for Windows Defender or antivirus blocking the connection

### Multiple network adapters
- If you have multiple network adapters (Ethernet, Wi-Fi, VPN), ToolCEO shows all available IPs
- Use the QR code for your active Wi-Fi connection
- Disable VPN adapters if they interfere

## Uninstalling

To remove Phone Transfer:

1. Open ToolCEO Settings → Features
2. Click "Uninstall" next to Phone Transfer
3. Approve the UAC prompt to remove firewall rules
4. Close ToolCEO
5. (Optional) Manually delete the feature folder:
   ```
   %APPDATA%\toolceo\features\phone-transfer\
   ```

## Technical Details

### Firewall Rules Created
Two inbound rules are added to Windows Defender Firewall:
- **Rule 1**: "ToolCEO Phone Transfer 2.0.2 Private" (Private profile)
- **Rule 2**: "ToolCEO Phone Transfer 2.0.2 Public" (Public profile)

Both rules:
- Allow inbound TCP traffic on port 8766
- Restricted to `LocalSubnet` only
- Do not expose your PC to the internet

### Files Installed
```
%APPDATA%\toolceo\features\phone-transfer\
├── PhoneTransferHost.exe           (Gateway server)
├── ToolCEO Phone Transfer Setup.exe (Elevated local network setup)
├── frontend\mobile\
│   ├── mobile_upload.css           (Mobile page styles)
│   └── mobile_upload.js            (Mobile page logic)
├── assets\
│   └── icon.png                    (ToolCEO logo)
├── feature.json                    (Package manifest)
├── install-state.json              (Installation status)
└── README.md                       (This file)
```

### Network Ports
- **8765**: Main ToolCEO backend (127.0.0.1 only, not exposed)
- **8766**: Phone Transfer gateway (0.0.0.0, local network only)

## Code Signing

This package's executables are unsigned. When running the firewall helper, Windows will show **"Unknown Publisher"** in the UAC prompt. For production releases, sign the executables with an Authenticode certificate so Windows shows the verified publisher name.

## Support

For issues, feature requests, or questions:
- GitHub: [github.com/NomanRafique01/ToolCEO_Modules](https://github.com/NomanRafique01/ToolCEO_Modules)
- Report bugs in ToolCEO's main repository

## Privacy & Security

- **Local only**: All traffic stays on your local Wi-Fi network
- **No cloud**: Files are transferred directly from phone to PC
- **No logging**: Phone Transfer doesn't log file names, contents, or IP addresses
- **Automatic cleanup**: Temporary files are deleted after transfer or session expiry
- **Session-based**: Each QR code is a unique session that expires in 15 minutes

## Version History

### 2.0.2 (Current)
- Initial release for ToolCEO 2.0.2
- Support for image tools (Images to PDF, Compress Images, etc.)
- Support for document tools (PDF, Word, Excel, PowerPoint, etc.)
- Job progress mirroring (see conversion progress on phone)
- Download completed files directly to phone
- Drag-to-reorder files on mobile interface

## License

This feature package is part of ToolCEO and follows the same license terms as the main application.

---

**ToolCEO** - Your Desktop Productivity Powerhouse

