# Workbench renderer integrations

The sidebar account row, composer balance and model picker use one window-local
`molink-store.ts` and the existing MoLink RPC. The login step and sidebar share
`molink-login.ts` for browser approval. Only the server owns credentials.
`SidebarPane.tsx` mounts the pinned row, and `FreeFormInput.tsx` keeps the compact
composer entry. Use the existing popover, theme tokens and @molink/oem strings.
Preserve keyboard navigation and keep private credentials out of rendered content.

Run `bun test ./apps/electron/src/renderer/oem` and `bun run typecheck:electron`
from the repository root. Check narrow windows, both themes, low balance, signed-out,
expired and offline accounts. Update this file when changing entry points or RPC usage.

On Windows, `App.tsx` mounts `TraySync` for a ready workspace. It projects the
existing Jotai session and task state, current language and formatted balance
into the preload API in `../../oem/tray-bridge.ts`. Never send message previews,
tool outputs or credentials. Clicks route through the existing renderer actions.
The application settings page mounts `TraySettings` and relays notification
changes to live windows. Standalone task completion uses `useNotifications`
only while the parent is idle. Active turns keep their own notification.
Check the settings toggles, live task count, signed-out balance and notification
suppression with a focused window and with notifications disabled.
