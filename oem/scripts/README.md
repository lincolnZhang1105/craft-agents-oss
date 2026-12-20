# Workbench maintenance scripts

Run from the fork root with Bun. These commands are for development only and
are not loaded by Electron. Their entry point is the upgrade sequence in
`../../OEM_PATCHES.md`.

- `bun test --isolate ./oem/scripts/branding.test.ts` checks the translated UI,
  interpolation and OAuth return page. Keep source names and legal credits intact.
- `bun oem/scripts/rebrand.ts --check` checks brand substitutions without
  changing files. Only omit `--check` for the intentional rebrand pass.
- `bun oem/scripts/check-upstream-tray.ts vX.Y.Z` reads the fetched Git tree
  before merging. A clean Craft v0.16.5 tree returns 0. The tray-enabled
  MoLink revision returns 1 with matching files. Missing refs and search errors
  return 2. No checkout, push or network access is required.

Keep the parent README and the upgrade sequence aligned when adding a script
or changing flags, exit statuses or review steps.
