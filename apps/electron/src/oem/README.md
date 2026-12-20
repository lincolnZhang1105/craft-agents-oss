# Workbench desktop bridges

## Check-in failures

`checkin-frame.ts` holds the single failure channel. WindowManager sends no
payload. The main-frame bootstrap preload relays it as a DOM event so the
mounted verification can stop. Never expose IPC, proofs or URLs to the widget.

## Windows tray bridge

Shared wire types and the narrow preload API for the Windows tray. Main owns
native windows and settings. Renderer supplies counts, session links and formatted
balance only. Never expose generic IPC or credentials. Remove the bootstrap hook
and both consumers together if Craft replaces the bridge.

Validate with `bun run typecheck:electron` and `bun test ./apps/electron/src/main/oem ./apps/electron/src/renderer/oem`.
Update this file when changing the contract, entry points or test commands.
