# Windows startup repair

The desktop and Start Menu links start MoLinkLauncher.exe next to MoLink Agent.exe.
For an upgrade, the registered directory may still contain MoLink Workbench.exe.
The profile, launcher path, app ID, update feed and download URL remain stable.
Electron still handles single-instance behavior and updates. Existing shortcuts that point
directly to Electron must be migrated by the installer. Direct launches of the main binary
do not go through the launcher.

The assisted installer keeps manual setup interactive. On explicit restart,
electron-updater passes `--updated /S --force-run` on Windows. The NSIS
`customInit` hook also handles earlier clients sending only `--updated --force-run`.
It uses the original directory selected by electron-builder after `initMultiUser`.
A single matching user or machine installation with the app executable can
continue silently. Missing, moved and conflicting registrations retain the wizard.
A silent explicit restart shows a native NSIS Banner during extraction. Close it
inside customInstall. The stock --force-run handler is the only owner of relaunch.
Never start a second instance from the notice or use a fixed restart timeout.
An ordinary automatic update on quit has no `--force-run` and stays closed.
Recheck these flags and NSIS variables when updating electron-builder.

The Windows afterPack hook invokes buildLauncher from build.cjs. The build machine needs
the .NET Framework 4.x C# compiler supplied by Windows. No separate runtime installation is
needed on supported Windows 10/11 systems. The launcher embeds SHA-256 values and compressed
copies of six data files from the same Electron distribution. It never fetches repair bytes.
Rebuild the launcher with every release. An old launcher cannot repair a different app version.

The launcher checks the app version, required entry files and all six data hashes. Only a
missing or mismatched data file can be replaced. Repairs are staged and checked in the install
directory and committed by rename or replacement. An unreadable, locked or redirected file
is not a reason to force a replacement. Executables, DLLs, application code, settings and
workspaces are never rewritten. A recovery dialog offers retry, the official installer or exit.

Run from the checkout root on Windows:

```
node --test oem/windows-startup/tests/launcher.test.cjs
powershell.exe -NoProfile -File oem/windows-startup/installer.test.ps1
node oem/windows-startup/tests/packaged.cjs <path-to-win-unpacked>
```

The packaged smoke test copies the actual runtime and package metadata into a temporary
directory, with a minimal JavaScript entry point that checks ICU and the app version.
It never loads the real Workbench main process or writes into the build.

The installer fixture needs electron-builder's cached NSIS compiler and resources, or
ELECTRON_BUILDER_NSIS_DIR and ELECTRON_BUILDER_NSIS_RESOURCES_DIR. It uses isolated links
and simulated installation folders, records the wizard mode and never installs the
product. Before release also test a real upgrade and a fresh install
in a disposable Windows profile. A broken installation predating the launcher needs one
manual install over the same directory. Do not uninstall first.
