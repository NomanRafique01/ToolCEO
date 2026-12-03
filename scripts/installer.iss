; ToolCEO Inno Setup Script (v2.0.2)

#define MyAppName "ToolCEO"
#define MyAppVersion "2.0.2"
#define MyAppPublisher "ToolCEO"
#define MyAppExeName "ToolCEO.exe"
#define UnpackedDir "..\dist\win-unpacked"
#define OutputDir "..\dist"

[Setup]
AppId={{8F3B9A21-6C4D-4E7A-9B12-4F5E6D7C8A30}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
PrivilegesRequired=lowest
OutputDir={#OutputDir}
OutputBaseFilename=ToolCEO-{#MyAppVersion}-Inno-Setup
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
WizardSmallImageFile=..\assets\installer-small.bmp
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
ChangesAssociations=yes
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#UnpackedDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\icon.ico"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\icon.ico"; Tasks: desktopicon

[Registry]
; Register .tceo file association
Root: HKA; Subkey: "Software\Classes\.tceo"; ValueType: string; ValueName: ""; ValueData: "ToolCEO.Vault"; Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Classes\ToolCEO.Vault"; ValueType: string; ValueName: ""; ValueData: "ToolCEO Encrypted Vault"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\ToolCEO.Vault\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\icon.ico,0"
Root: HKA; Subkey: "Software\Classes\ToolCEO.Vault\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""

; Register Windows Explorer right-click context menu for .pdf files at the TOP
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert"; ValueType: string; ValueName: ""; ValueData: "Convert with ToolCEO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\icon.ico,0"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert"; ValueType: string; ValueName: "Position"; ValueData: "Top"
Root: HKCU; Subkey: "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" --quick-convert ""%1"""

[Run]
Filename: "ie4uinit.exe"; Parameters: "-show"; Flags: runhidden
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "taskkill"; Parameters: "/F /IM ""main_backend.exe"" /T"; Flags: runhidden waituntilterminated
Filename: "taskkill"; Parameters: "/F /IM ""ToolCEO.exe"" /T"; Flags: runhidden waituntilterminated
