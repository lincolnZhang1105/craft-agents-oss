# MoLink Agent service and shared resources

Reuse existing Workbench group keys after a rename. Prefer an active Agent key
when both names exist for a group. Never rename or revoke keys on startup.

The shared `reasoning.ts` policy matches model IDs for group sync, the renderer
(including older saved groups) and the Pi subprocess. Extend it only when the
relay accepts all five effort levels for a family.

The package exports brand and locale constants, relay/account clients, browser
authorization and login coordination, image sources and announcements through
the subpaths in package.json. Keep these modules independent of Electron and Craft.
Server adapters in packages/server-core/src/oem own credential storage and RPC.
`workbenchMessages` brands only static locale entries before interpolation. Keep
third-party source names, dynamic content and legal credits unchanged.
The renderer uses the shared translations and the public profile returned by RPC.
Keep the account shortcuts, sign-out warning and appearance labels in the
Chinese and English bundles in `src/i18n.ts`. The renderer owns menu behavior.

`MolinkAccountService.checkin` uses the dedicated Workbench status and claim
routes with the user's `checkin:write` grant. Keep the legacy dashboard routes
session-only. A conflict triggers a status read. Never retry a claim automatically.
Use the reward and unit reported by the server, including any milestone bonus.

Run `bun test ./packages/molink-oem/src` at the repository root. Keep the
package exports, this document and OEM_PATCHES.md aligned when changing boundaries.
