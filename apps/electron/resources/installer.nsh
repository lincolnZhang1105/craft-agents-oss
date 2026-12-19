; MoLink OEM: older clients pass --updated --force-run without /S. After
; initMultiUser, only skip the wizard for one existing install in its registered
; directory. Leave manual installs and ordinary quit updates alone. Remove
; customInit to return mode selection to electron-builder.
!macro customInit
  ${If} ${isUpdated}
  ${AndIf} ${isForceRun}
    SetSilent normal
    ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ${If} $installMode == "CurrentUser"
      ${AndIf} $perUserInstallationFolder == "$INSTDIR"
      ${AndIf} $perMachineInstallationFolder == ""
        SetSilent silent
      ${ElseIf} $installMode == "all"
      ${AndIf} $perMachineInstallationFolder == "$INSTDIR"
      ${AndIf} $perUserInstallationFolder == ""
        SetSilent silent
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; MoLink OEM: Route both new and retained shortcuts through the Windows preflight.
; Assisted upgrades can remove links. Recreate them with the Electron icon and app ID.
; To drop preflight, restore $appExe targets here and remove the Windows afterPack call.
; MoLink OEM: remove the optional startup registration only on actual uninstall.
; Drop this macro when removing tray login preferences.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.getmolinkapi.workbench"
  ${EndIf}
!macroend

!macro customInstall
  ${IfNot} ${FileExists} "$INSTDIR\MoLinkLauncher.exe"
    MessageBox MB_OK|MB_ICONSTOP "MoLink Workbench 启动程序缺失，请重新下载安装包并安装。" /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}

  ; Both the finish page and --force-run use this target.
  StrCpy $launchLink "$INSTDIR\MoLinkLauncher.exe"
  SetOutPath $INSTDIR
  !ifndef DO_NOT_CREATE_DESKTOP_SHORTCUT
    ${IfNot} ${isNoDesktopShortcut}
      CreateShortCut "$newDesktopLink" "$launchLink" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ${EndIf}
  !endif
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    !insertmacro createMenuDirectory
    CreateShortCut "$newStartMenuLink" "$launchLink" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  !endif
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend
