# Exercise only customInstall, without a real installation, registry, desktop or Start Menu.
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
SilentInstall silent
OutFile "fixture.exe"
!include LogicLib.nsh
!addplugindir /x86-unicode "${TEST_PLUGINS}"
!include "${TEST_STDUTILS}"
!include "${TEST_INCLUDE}"
!define APP_DESCRIPTION "MoLink Workbench"
!define APP_ID "com.getmolinkapi.workbench"
!macro createMenuDirectory
!macroend
!macro _isNoDesktopShortcut _a _b _t _f
  ${StdUtils.TestParameter} $R9 "no-desktop-shortcut"
  StrCmp "$R9" "true" `${_t}` `${_f}`
!macroend
!define isNoDesktopShortcut `"" isNoDesktopShortcut ""`
Var appExe
Var newDesktopLink
Var newStartMenuLink
Var launchLink
Section
  StrCpy $INSTDIR "$EXEDIR\Custom Folder"
  SetOutPath $INSTDIR
  StrCpy $appExe "$INSTDIR\MoLink Workbench.exe"
  StrCpy $newDesktopLink "$EXEDIR\desktop.lnk"
  StrCpy $newStartMenuLink "$EXEDIR\menu.lnk"
  StrCpy $launchLink "$newStartMenuLink"
  !insertmacro customInstall
  ${If} $launchLink != "$INSTDIR\MoLinkLauncher.exe"
    SetErrorLevel 42
  ${EndIf}
SectionEnd
'@

$dir = Join-Path ([IO.Path]::GetTempPath()) ("molink-links-" + [guid]::NewGuid().ToString('N'))
$app = Join-Path $dir 'Custom Folder'
$links = @("$dir\desktop.lnk", "$dir\menu.lnk")
$main = "$app\MoLink Workbench.exe"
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
    foreach ($path in ($links + @("$dir\fixture.nsi", "$dir\fixture.exe", $main, $launcher))) {
        [IO.File]::Delete($path)
    }
    [IO.Directory]::Delete($app)
    [IO.Directory]::Delete($dir)
}
