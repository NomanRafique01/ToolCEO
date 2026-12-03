!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef BUILD_UNINSTALLER
  Var TaskDesktopShortcut
  Var TaskQuickLaunch
  Var TaskFirewallRule

  Var TasksDialog
  Var CheckboxDesktop
  Var CheckboxQuickLaunch
  Var CheckboxFirewall
  Var ReadyDialog

  !macro customWelcomePage
    !define MUI_WELCOMEPAGE_TITLE "Welcome to the ToolCEO Setup Wizard"
    !define MUI_WELCOMEPAGE_TEXT "This will install ToolCEO on your computer.$\r$\n$\r$\nToolCEO is an all-in-one offline toolkit for private local file conversion and document utilities.$\r$\n$\r$\nClick Next to continue, or Cancel to exit Setup."
    !insertmacro MUI_PAGE_WELCOME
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

  ${NSD_CreateCheckbox} 12u 44u 100% 14u "Create a &desktop shortcut"
  Pop $CheckboxDesktop
  ${If} $TaskDesktopShortcut == "1"
    ${NSD_Check} $CheckboxDesktop
  ${EndIf}

  ${NSD_CreateCheckbox} 12u 62u 100% 14u "Add $\"Convert with ToolCEO$\" to PDF &right-click menu (Quick Launch)"
  Pop $CheckboxQuickLaunch
  ${If} $TaskQuickLaunch == "1"
    ${NSD_Check} $CheckboxQuickLaunch
  ${EndIf}

  ${NSD_CreateCheckbox} 12u 80u 100% 14u "Allow offline local backend in Windows &Firewall (recommended)"
  Pop $CheckboxFirewall
  ${If} $TaskFirewallRule == "1"
    ${NSD_Check} $CheckboxFirewall
  ${EndIf}

  nsDialogs::Show
FunctionEnd

Function TasksPageLeave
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
  ${If} $TaskDesktopShortcut == "1"
    StrCpy $1 "$1$\r$\n      - Create a desktop shortcut"
  ${EndIf}
  ${If} $TaskQuickLaunch == "1"
    StrCpy $1 "$1$\r$\n      - Add $\"Convert with ToolCEO$\" to PDF right-click menu (Quick Launch)"
  ${EndIf}
  ${If} $TaskFirewallRule == "1"
    StrCpy $1 "$1$\r$\n      - Allow offline local backend in Windows Firewall"
  ${EndIf}
  ${If} $TaskDesktopShortcut != "1"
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
  BrandingText "ToolCEO Desktop Toolkit"
  ShowInstDetails nevershow
  ShowUninstDetails nevershow

  !define MUI_ABORTWARNING
  !define MUI_UNABORTWARNING
  !define MUI_FINISHPAGE_TITLE "Completing the ToolCEO Setup Wizard"
  !define MUI_FINISHPAGE_TEXT "Setup has finished installing ToolCEO on your computer. The application may be launched by selecting the installed shortcuts.$\r$\n$\r$\nClick Finish to exit Setup."
  !define MUI_UNWELCOMEPAGE_TITLE "Uninstall ToolCEO"
  !define MUI_UNWELCOMEPAGE_TEXT "This wizard will remove ToolCEO from your computer.$\r$\n$\r$\nYour local ToolCEO application files and shortcuts will be removed."
  !define MUI_UNFINISHPAGE_TITLE "ToolCEO has been removed"
  !define MUI_UNFINISHPAGE_TEXT "ToolCEO was successfully removed from your computer."
!macroend

!macro customInit
  SetDetailsPrint none
  SetDetailsView hide

  # Default all tasks to enabled (for silent installs and default Next->Next flow)
  StrCpy $TaskDesktopShortcut "1"
  StrCpy $TaskQuickLaunch "1"
  StrCpy $TaskFirewallRule "1"

  # Terminate any running background backend or app instances before setup starts.
  # This prevents locked files (.exe/.dll) from triggering retry loops during installation.
  nsExec::Exec 'taskkill /F /IM "main_backend.exe" /T'
  nsExec::Exec 'taskkill /F /IM "ToolCEO.exe" /T'
!macroend

!macro customCheckAppRunning
  # Ensure all ToolCEO and backend processes are stopped so extraction never retries or loops
  nsExec::Exec 'taskkill /F /IM "main_backend.exe" /T'
  nsExec::Exec 'taskkill /F /IM "ToolCEO.exe" /T'
!macroend

!macro customInstall
  SetDetailsPrint none
  SetDetailsView hide

  # Pre-authorize ToolCEO's offline local backend with Windows Firewall if selected.
  ${If} $TaskFirewallRule == "1"
    nsExec::Exec 'netsh advfirewall firewall add rule name="ToolCEO Backend" dir=in action=allow program="$INSTDIR\resources\engines\python\main_backend\main_backend.exe" enable=yes'
    nsExec::Exec 'netsh advfirewall firewall add rule name="ToolCEO Backend" dir=in action=allow program="$INSTDIR\resources\engines\python\main_backend.exe" enable=yes'
  ${EndIf}

  # Purge any old/stale ToolCEO shortcuts from previous installs (both subfolder and root, current and all users)
  SetShellVarContext all
  Delete "$SMPROGRAMS\ToolCEO.lnk"
  RMDir /r "$SMPROGRAMS\ToolCEO"
  Delete "$DESKTOP\ToolCEO.lnk"
  SetShellVarContext current
  Delete "$SMPROGRAMS\ToolCEO.lnk"
  RMDir /r "$SMPROGRAMS\ToolCEO"
  Delete "$DESKTOP\ToolCEO.lnk"
  Delete "$QUICKLAUNCH\ToolCEO.lnk"
  Delete "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\ToolCEO.lnk"

  # Create fresh Start Menu shortcut using ToolCEO.exe's embedded icon (never blank or stale-cached)
  SetOutPath "$INSTDIR"
  CreateShortCut "$SMPROGRAMS\ToolCEO.lnk" "$INSTDIR\ToolCEO.exe" "" "$INSTDIR\ToolCEO.exe" 0 SW_SHOWNORMAL "" "ToolCEO - All-in-one offline file toolkit"

  # Respect the user's Desktop shortcut choice from the Additional Tasks page.
  ${If} $TaskDesktopShortcut == "1"
    CreateShortCut "$DESKTOP\ToolCEO.lnk" "$INSTDIR\ToolCEO.exe" "" "$INSTDIR\ToolCEO.exe" 0 SW_SHOWNORMAL "" "ToolCEO - All-in-one offline file toolkit"
  ${EndIf}

  # Register Windows Explorer right-click context menu for .pdf files at the TOP
  ${If} $TaskQuickLaunch == "1"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert" "" "Convert with ToolCEO"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert" "Icon" "$INSTDIR\ToolCEO.exe,0"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert" "Position" "Top"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert" "MultiSelectModel" "Player"
    WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert\command" "" '"$INSTDIR\ToolCEO.exe" --quick-convert "%1"'
  ${EndIf}

  # Refresh Windows Shell icon cache so old ToolCEO icons never linger
  nsExec::Exec 'ie4uinit.exe -ClearIconCache'
  nsExec::Exec 'ie4uinit.exe -show'
!macroend

!macro customUnInit
  SetDetailsPrint none
  SetDetailsView hide

  # Stop backend and app before uninstalling so files are cleanly removed
  nsExec::Exec 'taskkill /F /IM "main_backend.exe" /T'
  nsExec::Exec 'taskkill /F /IM "ToolCEO.exe" /T'
!macroend

!macro customUnInstall
  SetDetailsPrint none
  SetDetailsView hide
  DetailPrint "Removing ToolCEO..."
  # Clean up shortcuts, firewall rule, PDF context menu, and icon cache on uninstall
  SetShellVarContext all
  Delete "$SMPROGRAMS\ToolCEO.lnk"
  RMDir /r "$SMPROGRAMS\ToolCEO"
  Delete "$DESKTOP\ToolCEO.lnk"
  SetShellVarContext current
  Delete "$SMPROGRAMS\ToolCEO.lnk"
  RMDir /r "$SMPROGRAMS\ToolCEO"
  Delete "$DESKTOP\ToolCEO.lnk"
  Delete "$QUICKLAUNCH\ToolCEO.lnk"
  Delete "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\ToolCEO.lnk"
  nsExec::Exec 'netsh advfirewall firewall delete rule name="ToolCEO Backend"'
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\ToolCEOConvert"
  nsExec::Exec 'ie4uinit.exe -ClearIconCache'
  nsExec::Exec 'ie4uinit.exe -show'
!macroend
