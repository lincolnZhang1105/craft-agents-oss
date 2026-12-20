# MoLink Agent renderer integrations

Both model pickers use `thinking-menu.ts` to label the default and extra-high
effort levels. The picker state reevaluates old MoLink groups by model ID.
Other connections retain the upstream capability flags and labels.

The sidebar account row, composer balance and model picker use one window-local
`molink-store.ts` and the existing MoLink RPC. The login step and sidebar share
`molink-login.ts` for browser approval. Only the server owns credentials.
`AppShell.tsx` passes the existing settings and announcement actions through
`SidebarPane.tsx` and registers the pinned account button for keyboard navigation.
Clients without the account RPC keep the original footer. `AccountInSidebar`
hides the composer balance only while the account row is visible.
`AccountShortcuts.tsx` uses ThemeContext for dark, light and system mode and
marks explicit language choices before syncing them. Appearance settings put
existing palettes and workspace overrides behind Advanced colors.
Use the existing popover, theme tokens and @molink/oem strings.
Preserve keyboard navigation and keep private credentials out of rendered content.

`DailyCheckin.tsx` queries the current account only while its menu is open. A
click submits once via `molink:checkin`. Only the Turnstile widget may load in
the extra HTTPS frame allowed by `index.html`. Its private MessagePort carries
a single proof. Never load the dashboard or pass a credential into the frame.
The verification helper times out after 20 seconds for the initial load or
90 seconds overall. A failure only offers a local retry. Close the private port
on unmount, cancellation or completion. Never resubmit a claim automatically.
Check authorization, duplicate claims, cancelled verification and balance refresh.

Run `bun test ./apps/electron/src/renderer/oem` and `bun run typecheck:electron`
from the repository root. Check narrow windows, both themes, low balance, signed-out,
expired and offline accounts. Check that the language and theme pickers fit a
narrow window, the unread dot opens announcements, and cancelling sign-out keeps
group connections. Update this file when changing entry points or RPC usage.

On Windows, `App.tsx` mounts `TraySync` for a ready workspace. It projects the
existing Jotai session and task state, current language and formatted balance
into the preload API in `../../oem/tray-bridge.ts`. Never send message previews,
tool outputs or credentials. Clicks route through the existing renderer actions.
The application settings page mounts `TraySettings` and relays notification
changes to live windows. Standalone task completion uses `useNotifications`
only while the parent is idle. Active turns keep their own notification.
Check the settings toggles, live task count, signed-out balance and notification
suppression with a focused window and with notifications disabled.
