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

[Run]
; Pre-authorize backend & LAN mobile transfer port across all Wi-Fi profiles (Private + Public)
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""ToolCEO Backend"""; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""ToolCEO Mobile Port"""; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""ToolCEO Backend"" dir=in action=allow program=""{app}\resources\engines\python\main_backend.exe"" profile=any enable=yes"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""ToolCEO Mobile Port"" dir=in action=allow protocol=TCP localport=8765 profile=any enable=yes"; Flags: runhidden waituntilterminated
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "taskkill"; Parameters: "/F /IM ""main_backend.exe"" /T"; Flags: runhidden waituntilterminated
Filename: "taskkill"; Parameters: "/F /IM ""ToolCEO.exe"" /T"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""ToolCEO Backend"""; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""ToolCEO Mobile Port"""; Flags: runhidden waituntilterminated
