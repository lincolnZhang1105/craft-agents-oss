# MoLink Workbench OEM

This directory owns packaging helpers that run outside Electron. The desktop, server and
client domains live with their respective packages. See [OEM_PATCHES.md](../OEM_PATCHES.md)
for the upstream integration points.

- `scripts/rebrand.ts` applies the branding pass. Verify with `bun oem/scripts/rebrand.ts --check`.
- [windows-startup](./windows-startup/README.md) builds the Windows launcher during afterPack.
  It has no dependency on Electron, Node or a network connection at launch.

Keep platform-specific work behind the appropriate packaging hook. Update this map and
the patch list when changing build inputs, installation paths or upgrade behavior.
