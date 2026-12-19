# Workbench main-process integrations

`update-schedule.ts` owns the timer for packaged Workbench updates. The main process
in `../auto-update.ts` starts it on the launch check, forwards updater state changes
and power events, and disposes it at quit. It does not install updates or change
the feed. The scheduler has no Electron dependency. Keep lifecycle and retry changes
in sync with this document, OEM_PATCHES.md and the tests.

Run `bun test ./apps/electron/src/main/oem` and `bun run typecheck:electron` from the repository root.
