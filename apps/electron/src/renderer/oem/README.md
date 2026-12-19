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
