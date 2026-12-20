# MoLink Workbench OEM

This directory owns packaging helpers that run outside Electron. The desktop, server and
client domains live with their respective packages. See [OEM_PATCHES.md](../OEM_PATCHES.md)
for the upstream integration points.

- `scripts/rebrand.ts` applies the branding pass. Verify with `bun oem/scripts/rebrand.ts --check`.
- Run `bun oem/scripts/check-upstream-tray.ts vX.Y.Z` against the incoming Craft tag
  before merging. Exit 1 lists possible overlap for review. Exit 2 means that
  the revision or search could not be read. See OEM_PATCHES.md for migration.
- [windows-startup](./windows-startup/README.md) builds the Windows launcher during afterPack.
  It has no dependency on Electron, Node or a network connection at launch.
  Its NSIS test covers manual setup, the restart update notice and shortcut migration.

Keep platform-specific work behind the appropriate packaging hook. Update this map and
the patch list when changing build inputs, installation paths or upgrade behavior.
