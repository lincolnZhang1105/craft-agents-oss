# MoLink Agent main-process integrations

On Windows, `profile.ts` reuses an existing packaged Workbench profile before the
first session is opened. Fresh installations use Electron's current product name.
Remove the early hook from index.ts only after legacy profiles are migrated.

`update-schedule.ts` owns the timer for packaged Workbench updates. The main process
in `../auto-update.ts` starts it on the launch check, forwards updater state changes
and power events, and disposes it at quit. It does not install updates or change
the feed. The scheduler has no Electron dependency. Keep lifecycle and retry changes
in sync with this document, OEM_PATCHES.md and the tests.

Run `bun test ./apps/electron/src/main/oem` and `bun run typecheck:electron` from the repository root.

## Window load recovery

In `../window-manager.ts`, recover only a failed main frame. An aborted
navigation or child frame failure must not reload the workspace. Only the
check-in frame URL gets a payload-free failure notification. Run
`bun test --isolate ./apps/electron/src/main/oem/window-recovery.test.ts`
to exercise the listener with the Electron module replaced for this test.

## Windows tray

`windows-tray.ts` owns the native tray, icon, settings and managed-window IPC.
`tray-window.ts` contains the confirmed-close and reveal policy. `tray-status.ts`
validates display data and deduplicates sessions across windows. There is one
tray per GUI process, never one per workspace. Keep it out of headless mode.

`../index.ts` installs the controller and supplies update and quit state.
`../window-manager.ts` delegates only after the renderer confirms a close.
Second launch, deep link and notification handlers reveal only windows the tray
hid. Keep the crash timeout, quit cleanup and update handoff independent.

Close-to-tray defaults on. A marker in Electron userData named
`molink-close-to-tray.disabled` records opt-out. Login startup is opt-in for the
installed launcher only. Uninstall cleans the named HKCU Run entry and upgrade
preserves it. Never write login items just to query their status.

Test native close, double-click, a second window, explicit quit, deep links,
notification clicks and update restart on Windows. Update this file and
OEM_PATCHES.md for changes to the hooks, state, IPC or validation.
