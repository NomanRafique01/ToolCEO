; ToolCEO Inno Setup Script (v3.0.1)
; Pre-authorizes Windows Defender Firewall rules (Private + Public Wi-Fi)
; during elevated installation so no firewall warning appears on first launch.

#define MyAppName "ToolCEO"
#define MyAppVersion "3.0.1"
#define MyAppPublisher "ToolCEO"
#define MyAppExeName "ToolCEO.exe"
#define UnpackedDir "..\dist\featurephone-v" + MyAppVersion + "\win-unpacked"
#define OutputDir "..\dist\featurephone-v" + MyAppVersion

[Setup]
AppId={{8F3B9A21-6C4D-4E7A-9B12-4F5E6D7C8A30}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
PrivilegesRequired=admin
OutputDir={#OutputDir}
OutputBaseFilename=ToolCEO-{#MyAppVersion}-Inno-Setup
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\app_icon_{#MyAppVersion}.ico
WizardImageFile=..\assets\installer-sidebar.bmp
WizardSmallImageFile=..\assets\installer-small.bmp
Compression=lzma2/normal
SolidCompression=no
InternalCompressLevel=none
WizardStyle=modern
ChangesAssociations=yes
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "startmenuicon"; Description: "Create a Start Menu shortcut"; GroupDescription: "{cm:AdditionalIcons}"
Name: "pintotaskbar"; Description: "Pin ToolCEO to Taskbar"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[InstallDelete]
Type: files; Name: "{userprograms}\ToolCEO.lnk"
Type: files; Name: "{commonprograms}\ToolCEO.lnk"
Type: filesandordirs; Name: "{userprograms}\ToolCEO"
Type: filesandordirs; Name: "{commonprograms}\ToolCEO"
Type: files; Name: "{autodesktop}\ToolCEO.lnk"

[Files]
Source: "{#UnpackedDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\assets\icon.ico"; DestDir: "{app}"; DestName: "app_icon_{#MyAppVersion}.ico"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\app_icon_{#MyAppVersion}.ico"; Tasks: startmenuicon
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"; IconFilename: "{app}\app_icon_{#MyAppVersion}.ico"; Tasks: startmenuicon
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\app_icon_{#MyAppVersion}.ico"; Tasks: desktopicon

[Registry]
; Register .tceo file association
Root: HKA; Subkey: "Software\Classes\.tceo"; ValueType: string; ValueName: ""; ValueData: "ToolCEO.Vault"; Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Classes\ToolCEO.Vault"; ValueType: string; ValueName: ""; ValueData: "ToolCEO Encrypted Vault"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\ToolCEO.Vault\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\icon.ico,0"
Root: HKA; Subkey: "Software\Classes\ToolCEO.Vault\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""

; Register Windows Explorer right-click context menu for .pdf, .ppt, and .pptx files at the TOP
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\app_icon_{#MyAppVersion}.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

[Run]
; Pre-authorize backend & LAN mobile transfer port across all Wi-Fi profiles (Private + Public)
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""ToolCEO Backend"""; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""ToolCEO Mobile Port"""; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""ToolCEO Backend"" dir=in action=allow program=""{app}\resources\engines\python\main_backend\main_backend.exe"" profile=any enable=yes"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""ToolCEO Backend"" dir=in action=allow program=""{app}\resources\engines\python\main_backend.exe"" profile=any enable=yes"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""ToolCEO Mobile Port"" dir=in action=allow protocol=TCP localport=8765 profile=any enable=yes"; Flags: runhidden waituntilterminated
Filename: "ie4uinit.exe"; Parameters: "-ClearIconCache"; Flags: runhidden nowait
Filename: "ie4uinit.exe"; Parameters: "-show"; Flags: runhidden nowait
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command ""$shell = New-Object -ComObject Shell.Application; $folder = $shell.Namespace('{app}'); $item = $folder.ParseName('{#MyAppExeName}'); if ($item) {{ $verb = $item.Verbs() | Where-Object {{ $_.Name.Replace('&','') -match 'Pin to taskbar' }}; if ($verb) {{ $verb.DoIt() }} }}"""; Tasks: pintotaskbar; Flags: runhidden nowait
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{userprograms}\ToolCEO.lnk"
Type: files; Name: "{commonprograms}\ToolCEO.lnk"
Type: files; Name: "{autodesktop}\ToolCEO.lnk"
Type: filesandordirs; Name: "{group}"

[UninstallRun]
Filename: "taskkill"; Parameters: "/F /IM ""main_backend.exe"" /T"; Flags: runhidden waituntilterminated
Filename: "taskkill"; Parameters: "/F /IM ""ToolCEO.exe"" /T"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""ToolCEO Backend"""; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""ToolCEO Mobile Port"""; Flags: runhidden waituntilterminated
