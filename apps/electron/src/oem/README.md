# Windows tray bridge

Shared wire types and the narrow preload API for the Windows tray. Main owns
native windows and settings. Renderer supplies counts, session links and formatted
balance only. Never expose generic IPC or credentials. Remove the bootstrap hook
and both consumers together if Craft replaces the bridge.

Validate with `bun run typecheck:electron` and `bun test ./apps/electron/src/main/oem ./apps/electron/src/renderer/oem`.
Update this file when changing the contract, entry points or test commands.
