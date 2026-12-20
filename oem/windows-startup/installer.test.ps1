# Exercise customInit and customInstall without touching the real installation or registry.
$ErrorActionPreference = 'Stop'
$cache = Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\nsis'
$nsis = $env:ELECTRON_BUILDER_NSIS_DIR
if (!$nsis) { $nsis = Join-Path $cache 'nsis-3.0.4.1' }
$resources = $env:ELECTRON_BUILDER_NSIS_RESOURCES_DIR
if (!$resources) { $resources = Join-Path $cache 'nsis-resources-3.4.1' }
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$fixture = @'
Unicode true
RequestExecutionLevel user
OutFile "fixture.exe"
!include LogicLib.nsh
!addplugindir /x86-unicode "${TEST_PLUGINS}"
!include "${TEST_STDUTILS}"
!include "${TEST_INCLUDE}"
!define APP_DESCRIPTION "MoLink Agent"
!define APP_ID "com.getmolinkapi.workbench"
!define APP_EXECUTABLE_FILENAME "MoLink Agent.exe"
!macro createMenuDirectory
!macroend
!macro _isNoDesktopShortcut _a _b _t _f
  ${StdUtils.TestParameter} $R9 "no-desktop-shortcut"
  StrCmp "$R9" "true" `${_t}` `${_f}`
!macroend
!define isNoDesktopShortcut `"" isNoDesktopShortcut ""`
!macro _isUpdated _a _b _t _f
  ${StdUtils.TestParameter} $R9 "updated"
  StrCmp "$R9" "true" `${_t}` `${_f}`
!macroend
!define isUpdated `"" isUpdated ""`
!macro _isForceRun _a _b _t _f
  ${StdUtils.TestParameter} $R9 "force-run"
  StrCmp "$R9" "true" `${_t}` `${_f}`
!macroend
!define isForceRun `"" isForceRun ""`
Var perMachineInstallationFolder
Var perUserInstallationFolder
Var installMode
Var appExe
Var newDesktopLink
Var newStartMenuLink
Var launchLink
Function .onInit
  ; Simulate the values electron-builder resolves in initMultiUser before customInit.
  StrCpy $INSTDIR "$EXEDIR\Custom Folder"
  StrCpy $installMode "CurrentUser"
  StrCpy $perUserInstallationFolder "$INSTDIR"
  ${StdUtils.TestParameter} $0 "machine"
  ${If} $0 == "true"
    StrCpy $installMode "all"
    StrCpy $perMachineInstallationFolder "$INSTDIR"
    StrCpy $perUserInstallationFolder ""
  ${EndIf}
  ${StdUtils.TestParameter} $0 "ambiguous"
  ${If} $0 == "true"
    StrCpy $perMachineInstallationFolder "$EXEDIR\Another installation"
  ${EndIf}
  ${StdUtils.TestParameter} $0 "moved"
  ${If} $0 == "true"
    StrCpy $perUserInstallationFolder "$EXEDIR\Old location"
  ${EndIf}
  !ifmacrodef customInit
    !insertmacro customInit
  !endif
  ; Record whether the real wizard would show. Always run this fixture headlessly.
  FileOpen $0 "$EXEDIR\mode.txt" w
  ${If} ${Silent}
    FileWrite $0 "silent"
  ${Else}
    FileWrite $0 "wizard"
  ${EndIf}
  FileClose $0
  ; Inspect the actual modeless update notice, never a simulated wizard.
  FindWindow $1 "#32770" "MoLink Agent"
  ${If} $1 != 0
    ; Banner text is a Static child. Verify the message, not just its title.
    FindWindow $2 "Static" "" $1
    StrCpy $3 ""
    ${DoWhile} $2 != 0
      System::Call 'user32::GetWindowTextW(p r2, w .r4, i 256)'
      StrCpy $3 "$3$4"
      FindWindow $2 "Static" "" $1 $2
    ${Loop}
    ${If} $3 == ""
      SetErrorLevel 45
      Quit
    ${EndIf}
  ${EndIf}
  FileOpen $0 "$EXEDIR\notice.txt" w
  FileWrite $0 "$1"
  FileClose $0
  SetSilent silent
FunctionEnd
Section
  ${If} $INSTDIR != "$EXEDIR\Custom Folder"
    SetErrorLevel 43
    Quit
  ${EndIf}
  SetOutPath $INSTDIR
  StrCpy $appExe "$INSTDIR\MoLink Agent.exe"
  StrCpy $newDesktopLink "$EXEDIR\desktop.lnk"
  StrCpy $newStartMenuLink "$EXEDIR\menu.lnk"
  StrCpy $launchLink "$newStartMenuLink"
  !insertmacro customInstall
  FindWindow $1 "#32770" "MoLink Agent"
  ${If} $1 != 0
    SetErrorLevel 44
    Quit
  ${EndIf}
  ${If} $launchLink != "$INSTDIR\MoLinkLauncher.exe"
    SetErrorLevel 42
  ${EndIf}
SectionEnd
'@

$dir = Join-Path ([IO.Path]::GetTempPath()) ("molink-links-" + [guid]::NewGuid().ToString('N'))
$app = Join-Path $dir 'Custom Folder'
$links = @("$dir\desktop.lnk", "$dir\menu.lnk")
$main = "$app\MoLink Agent.exe"
$launcher = "$app\MoLinkLauncher.exe"
$null = New-Item -ItemType Directory -Path $app
try {
    [IO.File]::WriteAllText("$dir\fixture.nsi", $fixture)
    & "$nsis\Bin\makensis.exe" /V2 /WX /INPUTCHARSET UTF8 "/DTEST_PLUGINS=$resources\plugins\x86-unicode" `
        "/DTEST_STDUTILS=$root\node_modules\app-builder-lib\templates\nsis\include\StdUtils.nsh" `
        "/DTEST_INCLUDE=$root\apps\electron\resources\installer.nsh" "$dir\fixture.nsi"
    if ($LASTEXITCODE) { throw 'NSIS fixture compilation failed.' }
    $wsh = New-Object -ComObject WScript.Shell
    $shell = New-Object -ComObject Shell.Application
    $null = New-Item -ItemType File -Path $main,$launcher
    function Test-MoLinkInstallMode([string]$scenario, [string]$flags, [string]$expected) {
        $params = @{ FilePath = "$dir\fixture.exe"; WindowStyle = 'Hidden'; Wait = $true; PassThru = $true }
        if ($flags) { $params.ArgumentList = $flags }
        $run = Start-Process @params
        if ($run.ExitCode) { throw "$scenario failed, exit $($run.ExitCode) (43 = changed install path)" }
        $actual = [IO.File]::ReadAllText("$dir\mode.txt")
        if ($expected -ne $actual) { throw "$scenario expected $expected, got $actual" }
        $notice = [IO.File]::ReadAllText("$dir\notice.txt") -ne '0'
        $restart = $expected -eq 'silent' -and $flags.Contains('--force-run') -and $flags.Contains('--updated')
        if ($notice -ne $restart) { throw "$scenario expected update notice: $restart, got $notice" }
        Write-Output "OK $scenario ($actual)"
    }
    Test-MoLinkInstallMode 'manual' '' 'wizard'
    Test-MoLinkInstallMode 'restart from 0.16.18' '--updated --force-run' 'silent'
    Test-MoLinkInstallMode 'restart from new client' '--updated /S --force-run' 'silent'
    Test-MoLinkInstallMode 'machine update' '--updated --force-run --machine' 'silent'
    Test-MoLinkInstallMode 'quit without restart' '--updated /S' 'silent'
    Test-MoLinkInstallMode 'force run only' '--force-run' 'wizard'
    Test-MoLinkInstallMode 'two installs' '--updated /S --force-run --ambiguous' 'wizard'
    Test-MoLinkInstallMode 'stale path' '--updated /S --force-run --moved' 'wizard'
    [IO.File]::Delete($main)
    $legacy = "$app\MoLink Workbench.exe"
    $null = New-Item -ItemType File -Path $legacy
    Test-MoLinkInstallMode 'upgrade from Workbench' '--updated /S --force-run' 'silent'
    Test-MoLinkInstallMode 'ambiguous Workbench install' '--updated /S --force-run --ambiguous' 'wizard'
    Remove-Item -LiteralPath $legacy
    Test-MoLinkInstallMode 'missing app' '--updated --force-run' 'wizard'
    $null = New-Item -ItemType File -Path $main
    foreach ($scenario in 'fresh', 'upgrade', 'no-desktop') {
        $params = @{ FilePath = "$dir\fixture.exe"; WindowStyle = 'Hidden'; Wait = $true; PassThru = $true }
        if ($scenario -eq 'upgrade') {
            foreach ($path in $links) {
                $old = $wsh.CreateShortcut($path)
                $old.TargetPath = $main
                $old.Save()
            }
            $params.ArgumentList = '--updated'
        } elseif ($scenario -eq 'no-desktop') {
            Remove-Item -LiteralPath $links[0]
            $params.ArgumentList = '--no-desktop-shortcut'
        }
        $run = Start-Process @params
        if ($run.ExitCode) { throw "$scenario failed, exit $($run.ExitCode) (42 = wrong finish-page target)" }
        foreach ($path in $links) {
            if ($scenario -eq 'no-desktop' -and $path -eq $links[0]) {
                if (Test-Path -LiteralPath $path) { throw 'Desktop opt-out ignored.' }
                continue
            }
            $lnk = $wsh.CreateShortcut($path)
            $item = $shell.NameSpace($dir).ParseName([IO.Path]::GetFileName($path))
            if ($lnk.TargetPath -ne $launcher -or $lnk.WorkingDirectory -ne $app -or
                (!$lnk.IconLocation.StartsWith("$main,")) -or
                $item.ExtendedProperty('System.AppUserModel.ID') -ne 'com.getmolinkapi.workbench') {
                throw "Unexpected shortcut in $scenario at $path"
            }
        }
        Write-Output "OK $scenario"
    }
    Remove-Item -LiteralPath $launcher
    $run = Start-Process -FilePath "$dir\fixture.exe" -WindowStyle Hidden -Wait -PassThru
    if ($run.ExitCode -ne 1) { throw "Unexpected missing-launcher result $($run.ExitCode)" }
    Write-Output "OK missing-launcher"
} finally {
    foreach ($path in ($links + @("$dir\fixture.nsi", "$dir\fixture.exe", "$dir\mode.txt", "$dir\notice.txt", $main, $launcher))) {
        [IO.File]::Delete($path)
    }
    [IO.Directory]::Delete($app)
    [IO.Directory]::Delete($dir)
}
