!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef BUILD_UNINSTALLER
  # Use NSIS native File /r extraction so the install progress bar advances
  # smoothly once from left to right (0% -> 100%) without Nsis7z resetting it,
  # and streams each extracted filename above the progress bar like Inno Setup.
  !ifndef APP_BUILD_DIR
    !if /FileExists "${PROJECT_DIR}\dist\${VERSION}\win-unpacked\*"
      !define APP_BUILD_DIR "${PROJECT_DIR}\dist\${VERSION}\win-unpacked"
    !else
      !if /FileExists "${PROJECT_DIR}\dist\featurephone-v${VERSION}\win-unpacked\*"
        !define APP_BUILD_DIR "${PROJECT_DIR}\dist\featurephone-v${VERSION}\win-unpacked"
      !else
        !define APP_BUILD_DIR "${PROJECT_DIR}\dist\win-unpacked"
      !endif
    !endif
  !endif

  Var TaskStartMenuShortcut
  Var TaskDesktopShortcut
  Var TaskQuickLaunch
  Var TaskFirewallRule

  Var TasksDialog
  Var CheckboxStartMenu
  Var CheckboxDesktop
  Var CheckboxQuickLaunch
  Var CheckboxFirewall
  Var ReadyDialog

  !macro customWelcomePage
    !define MUI_WELCOMEPAGE_TITLE "Welcome to the ToolCEO Setup Wizard"
    !define MUI_WELCOMEPAGE_TEXT "This will install ToolCEO on your computer.$\r$\n$\r$\nToolCEO is an all-in-one offline toolkit for private local file conversion and document utilities.$\r$\n$\r$\nClick Next to continue, or Cancel to exit Setup."
    !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipWelcomeIfInner
    !insertmacro MUI_PAGE_WELCOME

    Function SkipWelcomeIfInner
      ${If} ${UAC_IsInnerInstance}
        Abort
      ${EndIf}
    FunctionEnd
  !macroend

  !macro customPageAfterChangeDir
    Page custom TasksPageCreate TasksPageLeave
    Page custom ReadyPageCreate

    Function TasksPageCreate
  ${if} ${isUpdated}
    Abort
  ${endif}

  !insertmacro MUI_HEADER_TEXT "Select Additional Tasks" "Which additional tasks should be performed?"

  nsDialogs::Create 1018
  Pop $TasksDialog
  ${If} $TasksDialog == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 24u "Select the additional tasks you would like Setup to perform while installing ToolCEO, then click Next."
  Pop $0

  ${NSD_CreateLabel} 0 28u 100% 12u "Additional icons & integrations:"
  Pop $0

  ${NSD_CreateCheckbox} 12u 44u 100% 14u "Create a &Start Menu shortcut"
  Pop $CheckboxStartMenu
  ${If} $TaskStartMenuShortcut == "1"
    ${NSD_Check} $CheckboxStartMenu
  ${EndIf}

  ${NSD_CreateCheckbox} 12u 62u 100% 14u "Create a &desktop shortcut"
  Pop $CheckboxDesktop
  ${If} $TaskDesktopShortcut == "1"
    ${NSD_Check} $CheckboxDesktop
  ${EndIf}

  ${NSD_CreateCheckbox} 12u 80u 100% 14u "Add $\"Convert with ToolCEO$\" to file &right-click menu (Quick Launch)"
  Pop $CheckboxQuickLaunch
  ${If} $TaskQuickLaunch == "1"
    ${NSD_Check} $CheckboxQuickLaunch
  ${EndIf}

  ${NSD_CreateCheckbox} 12u 98u 100% 14u "Allow offline local backend in Windows &Firewall (recommended)"
  Pop $CheckboxFirewall
  ${If} $TaskFirewallRule == "1"
    ${NSD_Check} $CheckboxFirewall
  ${EndIf}

  nsDialogs::Show
FunctionEnd

Function TasksPageLeave
  ${NSD_GetState} $CheckboxStartMenu $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $TaskStartMenuShortcut "1"
  ${Else}
    StrCpy $TaskStartMenuShortcut "0"
  ${EndIf}

  ${NSD_GetState} $CheckboxDesktop $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $TaskDesktopShortcut "1"
  ${Else}
    StrCpy $TaskDesktopShortcut "0"
  ${EndIf}

  ${NSD_GetState} $CheckboxQuickLaunch $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $TaskQuickLaunch "1"
  ${Else}
    StrCpy $TaskQuickLaunch "0"
  ${EndIf}

  ${NSD_GetState} $CheckboxFirewall $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $TaskFirewallRule "1"
  ${Else}
    StrCpy $TaskFirewallRule "0"
  ${EndIf}
FunctionEnd

Function ReadyPageCreate
  ${if} ${isUpdated}
    Abort
  ${endif}

  !insertmacro MUI_HEADER_TEXT "Ready to Install" "Setup is now ready to begin installing ToolCEO on your computer."

  nsDialogs::Create 1018
  Pop $ReadyDialog
  ${If} $ReadyDialog == error
    Abort
  ${EndIf}

  # Match Inno Setup's "Install" button label on the Ready to Install page
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:&Install"

  ${NSD_CreateLabel} 0 0 100% 24u "Click Install to continue with the installation, or click Back if you want to review or change any settings."
  Pop $0

  StrCpy $1 "Destination location:$\r$\n      $INSTDIR$\r$\n$\r$\nAdditional tasks:"
  ${If} $TaskStartMenuShortcut == "1"
    StrCpy $1 "$1$\r$\n      - Create a Start Menu shortcut"
  ${EndIf}
  ${If} $TaskDesktopShortcut == "1"
    StrCpy $1 "$1$\r$\n      - Create a desktop shortcut"
  ${EndIf}
  ${If} $TaskQuickLaunch == "1"
    StrCpy $1 "$1$\r$\n      - Add $\"Convert with ToolCEO$\" to file right-click menu (Quick Launch)"
  ${EndIf}
  ${If} $TaskFirewallRule == "1"
    StrCpy $1 "$1$\r$\n      - Allow offline local backend in Windows Firewall"
  ${EndIf}
  ${If} $TaskStartMenuShortcut != "1"
  ${AndIf} $TaskDesktopShortcut != "1"
  ${AndIf} $TaskQuickLaunch != "1"
  ${AndIf} $TaskFirewallRule != "1"
    StrCpy $1 "$1$\r$\n      - (None)"
  ${EndIf}

  nsDialogs::CreateControl EDIT "${DEFAULT_STYLES}|${WS_TABSTOP}|${ES_MULTILINE}|${ES_READONLY}" "${__NSD_Text_EXSTYLE}" 0 28u 100% 96u "$1"
  Pop $0

    nsDialogs::Show
  FunctionEnd
  !macroend
!endif

!macro customHeader
  CRCCheck off
  ManifestDPIAware true
  ManifestSupportedOS all
  BrandingText "ToolCEO Desktop Toolkit"
  ShowInstDetails nevershow
  ShowUninstDetails nevershow

  !define MUI_ABORTWARNING
  !define MUI_UNABORTWARNING
  !ifndef MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH
    !define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight
  !endif
  !ifndef MUI_HEADERIMAGE_BITMAP_STRETCH
    !define MUI_HEADERIMAGE_BITMAP_STRETCH AspectFitHeight
  !endif
  !define MUI_WELCOMEPAGE_TITLE_3LINES
  !define MUI_FINISHPAGE_TITLE_3LINES
  !define MUI_FINISHPAGE_TITLE "Completing the ToolCEO Setup Wizard"
  !define MUI_FINISHPAGE_TEXT "Setup has finished installing ToolCEO on your computer. The application may be launched by selecting the installed shortcuts.$\r$\n$\r$\nClick Finish to exit Setup."
  !define MUI_UNWELCOMEPAGE_TITLE "Uninstall ToolCEO"
  !define MUI_UNWELCOMEPAGE_TEXT "This wizard will remove ToolCEO from your computer.$\r$\n$\r$\nYour local ToolCEO application files and shortcuts will be removed."
  !define MUI_UNFINISHPAGE_TITLE "ToolCEO has been removed"
  !define MUI_UNFINISHPAGE_TEXT "ToolCEO was successfully removed from your computer."
!macroend

!macro customInit
  SetDetailsPrint textonly
  SetDetailsView hide

  # Default all tasks to enabled (for silent installs and default Next->Next flow)
  StrCpy $TaskStartMenuShortcut "1"
  StrCpy $TaskDesktopShortcut "1"
  StrCpy $TaskQuickLaunch "1"
  StrCpy $TaskFirewallRule "1"
!macroend

# Skip the "Choose Installation Options" page and force per-machine (All Users)
# while keeping RequestExecutionLevel user so the installer opens instantly on click.
!macro customInstallMode
  StrCpy $isForceMachineInstall "1"
!macroend

!macro customCheckAppRunning
  # Ensure all ToolCEO and backend processes are stopped so extraction never retries or loops
  nsExec::Exec 'taskkill /F /IM "main_backend.exe" /T'
  nsExec::Exec 'taskkill /F /IM "ToolCEO.exe" /T'

  # Re-enable text-only status streaming after electron-builder's installSection.nsh sets SetDetailsPrint none
  SetDetailsView hide
  SetDetailsPrint textonly
  DetailPrint "Preparing to install ToolCEO..."
!macroend

!macro customInstall
  SetDetailsView hide
  SetDetailsPrint textonly
  DetailPrint "Configuring firewall and shortcuts..."

  # Pre-authorize ToolCEO's offline local backend & LAN mobile transfer port
  # across all network profiles (Private + Public Wi-Fi) so Windows Defender
  # Firewall never prompts on first launch.
  ${If} $TaskFirewallRule == "1"
    nsExec::Exec 'netsh advfirewall firewall delete rule name="ToolCEO Backend"'
    nsExec::Exec 'netsh advfirewall firewall delete rule name="ToolCEO Mobile Port"'
    nsExec::Exec 'netsh advfirewall firewall add rule name="ToolCEO Backend" dir=in action=allow program="$INSTDIR\resources\engines\python\main_backend\main_backend.exe" profile=any enable=yes'
    nsExec::Exec 'netsh advfirewall firewall add rule name="ToolCEO Backend" dir=in action=allow program="$INSTDIR\resources\engines\python\main_backend.exe" profile=any enable=yes'
    nsExec::Exec 'netsh advfirewall firewall add rule name="ToolCEO Mobile Port" dir=in action=allow protocol=TCP localport=8765 profile=any enable=yes'
  ${EndIf}

  # Purge any old/stale ToolCEO shortcuts from previous installs (both subfolder and root, current and all users)
  SetShellVarContext all
  WinShell::UninstShortcut "$SMPROGRAMS\ToolCEO.lnk"
  WinShell::UninstShortcut "$SMPROGRAMS\ToolCEO\ToolCEO.lnk"
  Delete "$SMPROGRAMS\ToolCEO.lnk"
  RMDir /r "$SMPROGRAMS\ToolCEO"
  Delete "$DESKTOP\ToolCEO.lnk"
  SetShellVarContext current
  WinShell::UninstShortcut "$SMPROGRAMS\ToolCEO.lnk"
  WinShell::UninstShortcut "$SMPROGRAMS\ToolCEO\ToolCEO.lnk"
  Delete "$SMPROGRAMS\ToolCEO.lnk"
  RMDir /r "$SMPROGRAMS\ToolCEO"
  Delete "$DESKTOP\ToolCEO.lnk"
  Delete "$QUICKLAUNCH\ToolCEO.lnk"
  Delete "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\ToolCEO.lnk"

  # Use a versioned icon filename so Windows IconCache never serves an old cached icon
  Delete "$INSTDIR\app_icon_*.ico"
  ${If} ${FileExists} "$INSTDIR\icon.ico"
    CopyFiles /SILENT "$INSTDIR\icon.ico" "$INSTDIR\app_icon_${VERSION}.ico"
  ${EndIf}
  StrCpy $0 "$INSTDIR\ToolCEO.exe"
  ${If} ${FileExists} "$INSTDIR\app_icon_${VERSION}.ico"
    StrCpy $0 "$INSTDIR\app_icon_${VERSION}.ico"
  ${EndIf}

  # Create fresh Start Menu shortcut with matching AppUserModelId and uncached icon
  SetOutPath "$INSTDIR"
  ${If} $TaskStartMenuShortcut == "1"
    CreateShortCut "$SMPROGRAMS\ToolCEO.lnk" "$INSTDIR\ToolCEO.exe" "" "$0" 0 SW_SHOWNORMAL "" "ToolCEO - All-in-one offline file toolkit"
    ClearErrors
    !ifdef APP_ID
      WinShell::SetLnkAUMI "$SMPROGRAMS\ToolCEO.lnk" "${APP_ID}"
    !else
      WinShell::SetLnkAUMI "$SMPROGRAMS\ToolCEO.lnk" "com.nythris.toolceo"
    !endif
    System::Call 'shell32.dll::SHChangeNotify(i 0x00000002, i 0x0005, w "$SMPROGRAMS\ToolCEO.lnk", p 0)'
    System::Call 'shell32.dll::SHChangeNotify(i 0x00001000, i 0x0005, w "$SMPROGRAMS", p 0)'
  ${EndIf}

  # Respect the user's Desktop shortcut choice from the Additional Tasks page.
  ${If} $TaskDesktopShortcut == "1"
    CreateShortCut "$DESKTOP\ToolCEO.lnk" "$INSTDIR\ToolCEO.exe" "" "$0" 0 SW_SHOWNORMAL "" "ToolCEO - All-in-one offline file toolkit"
    ClearErrors
    !ifdef APP_ID
      WinShell::SetLnkAUMI "$DESKTOP\ToolCEO.lnk" "${APP_ID}"
    !else
      WinShell::SetLnkAUMI "$DESKTOP\ToolCEO.lnk" "com.nythris.toolceo"
    !endif
  ${EndIf}

  # Ensure Uninstall registry entry has InstallLocation and uncached DisplayIcon for Start Menu Uninstall
  !ifdef UNINSTALL_REGISTRY_KEY
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayIcon" "$0,0"
  !endif

  # Register Windows Explorer right-click context menu for .pdf, .ppt, and .pptx files at the TOP
  ${If} $TaskQuickLaunch == "1"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'

    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'

    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'

    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'

    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'

    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'

    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'

    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'

    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'

    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert" "Icon" "$0,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'
  ${EndIf}

  # Refresh Windows Shell and Windows Search icon caches so old ToolCEO icons never linger
  nsExec::Exec 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "Get-ChildItem \"$$env:LOCALAPPDATA\Packages\Microsoft.Windows.Search_*\LocalState\AppIconCache\",\"$$env:LOCALAPPDATA\Packages\Microsoft.Windows.Cortana_*\LocalState\AppIconCache\" -Recurse -ErrorAction SilentlyContinue | Where-Object { -not $$_.PSIsContainer -and ($$_.Name -like \"*toolceo*\" -or $$_.Name -like \"*nythris*\") } | Remove-Item -Force -ErrorAction SilentlyContinue"'
  System::Call 'shell32.dll::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  nsExec::Exec 'ie4uinit.exe -show'
!macroend

!macro customUnInit
  SetDetailsPrint textonly
  SetDetailsView hide

  # Stop backend and app before uninstalling so files are cleanly removed
  nsExec::Exec 'taskkill /F /IM "main_backend.exe" /T'
  nsExec::Exec 'taskkill /F /IM "ToolCEO.exe" /T'
!macroend

!macro customUnInstall
  SetDetailsPrint textonly
  SetDetailsView hide
  DetailPrint "Removing ToolCEO..."
  SetDetailsPrint none
  # Clean up shortcuts, firewall rules, context menus, and icon cache on uninstall
  SetShellVarContext all
  WinShell::UninstShortcut "$SMPROGRAMS\ToolCEO.lnk"
  WinShell::UninstShortcut "$SMPROGRAMS\ToolCEO\ToolCEO.lnk"
  WinShell::UninstShortcut "$DESKTOP\ToolCEO.lnk"
  Delete "$SMPROGRAMS\ToolCEO.lnk"
  RMDir /r "$SMPROGRAMS\ToolCEO"
  Delete "$DESKTOP\ToolCEO.lnk"
  SetShellVarContext current
  WinShell::UninstShortcut "$SMPROGRAMS\ToolCEO.lnk"
  WinShell::UninstShortcut "$SMPROGRAMS\ToolCEO\ToolCEO.lnk"
  WinShell::UninstShortcut "$DESKTOP\ToolCEO.lnk"
  Delete "$SMPROGRAMS\ToolCEO.lnk"
  RMDir /r "$SMPROGRAMS\ToolCEO"
  Delete "$DESKTOP\ToolCEO.lnk"
  Delete "$QUICKLAUNCH\ToolCEO.lnk"
  Delete "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\ToolCEO.lnk"
  Delete "$INSTDIR\app_icon_*.ico"
  nsExec::Exec 'netsh advfirewall firewall delete rule name="ToolCEO Backend"'
  nsExec::Exec 'netsh advfirewall firewall delete rule name="ToolCEO Mobile Port"'
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.ppt\shell\ToolCEOConvert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.pptx\shell\ToolCEOConvert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.doc\shell\ToolCEOConvert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.docx\shell\ToolCEOConvert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.png\shell\ToolCEOConvert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\ToolCEOConvert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\ToolCEOConvert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.svg\shell\ToolCEOConvert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.webp\shell\ToolCEOConvert"
  System::Call 'shell32.dll::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  nsExec::Exec 'ie4uinit.exe -show'
!macroend

!ifdef BUILD_UNINSTALLER
  Var /GLOBAL unTotalFiles
  Var /GLOBAL unDeletedFiles
  Var /GLOBAL unLastPrintTick
  Var /GLOBAL unProgressBar

  Function un.CountFiles
    Exch $0
    Push $1
    Push $2

    FindFirst $1 $2 "$0\*.*"
    loop:
      StrCmp $2 "" done
      StrCmp $2 "." next
      StrCmp $2 ".." next
      IfFileExists "$0\$2\*.*" isDir isFile
      isDir:
        Push "$0\$2"
        Call un.CountFiles
        Goto next
      isFile:
        IntOp $unTotalFiles $unTotalFiles + 1
      next:
        FindNext $1 $2
        Goto loop
    done:
      FindClose $1
      Pop $2
      Pop $1
      Pop $0
  FunctionEnd

  Function un.SmoothRemoveDir
    Exch $0
    Push $1
    Push $2
    Push $3
    Push $4

    FindFirst $1 $2 "$0\*.*"
    loop:
      StrCmp $2 "" done
      StrCmp $2 "." next
      StrCmp $2 ".." next
      IfFileExists "$0\$2\*.*" isDir isFile
      isDir:
        Push "$0\$2"
        Call un.SmoothRemoveDir
        SetDetailsPrint none
        RMDir "$0\$2"
        Goto next
      isFile:
        SetDetailsPrint none
        Delete "$0\$2"
        IntOp $unDeletedFiles $unDeletedFiles + 1

        System::Call 'kernel32::GetTickCount() i .r3'
        IntOp $4 $3 - $unLastPrintTick
        ${If} $4 >= 50
          StrCpy $unLastPrintTick $3
          SetDetailsPrint textonly
          DetailPrint "Removing: $2"
          SetDetailsPrint none

          ${If} $unProgressBar != 0
            IntOp $4 $unDeletedFiles * 90
            IntOp $4 $4 / $unTotalFiles
            IntOp $4 $4 + 5
            SendMessage $unProgressBar 1026 $4 0
          ${EndIf}
        ${EndIf}
      next:
        FindNext $1 $2
        Goto loop
    done:
      FindClose $1
      Pop $4
      Pop $3
      Pop $2
      Pop $1
      Pop $0
  FunctionEnd

  !macro customRemoveFiles
    ${if} ${isUpdated}
      CreateDirectory "$PLUGINSDIR\old-install"

      Push ""
      Call un.atomicRMDir
      Pop $R0

      ${if} $R0 != 0
        DetailPrint "File is busy, aborting: $R0"

        # Attempt to restore previous directory
        Push ""
        Call un.restoreFiles
        Pop $R0

        Abort `Can't rename "$INSTDIR" to "$PLUGINSDIR\old-install".`
      ${endif}

      SetOutPath $TEMP
      SetDetailsPrint none
      RMDir /r $INSTDIR
    ${else}
      SetOutPath $TEMP

      # Locate the InstFiles progress bar (control 1004 inside inner #32770 dialog)
      FindWindow $R0 "#32770" "" $HWNDPARENT
      GetDlgItem $unProgressBar $R0 1004
      ${If} $unProgressBar != 0
        SendMessage $unProgressBar 1030 0 100
        SendMessage $unProgressBar 1026 3 0
      ${EndIf}

      StrCpy $unTotalFiles 0
      StrCpy $unDeletedFiles 0
      StrCpy $unLastPrintTick 0

      SetDetailsPrint textonly
      DetailPrint "Scanning installed files..."
      SetDetailsPrint none

      Push "$INSTDIR"
      Call un.CountFiles
      ${If} $unTotalFiles <= 0
        StrCpy $unTotalFiles 1
      ${EndIf}

      Push "$INSTDIR"
      Call un.SmoothRemoveDir

      # Fallback cleanup for any remaining empty directories
      SetDetailsPrint none
      RMDir /r $INSTDIR

      SetDetailsPrint textonly
      DetailPrint "Cleaning up application data..."
      ${If} $unProgressBar != 0
        SendMessage $unProgressBar 1026 98 0
      ${EndIf}
      SetDetailsPrint none
    ${endif}
  !macroend
!endif
