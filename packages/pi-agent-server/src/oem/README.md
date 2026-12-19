# Windows Bash for MoLink Workbench

The Pi server registers this factory in ../index.ts before applying the normal tool hooks.
Electron selects a configured or bundled Git Bash. The Pi subprocess inherits that selection
through CLAUDE_CODE_GIT_BASH_PATH. Pass its absolute executable path to the SDK, which
otherwise searches system Git and PATH. Leave non-Windows hosts and invalid selections to Pi.
This module depends only on Node built-ins and the Pi SDK. It never writes user settings.

Run bun test ./packages/pi-agent-server/src/oem from the repository root. The Windows smoke
test uses apps/electron/vendor/git when available. Update this file and OEM_PATCHES.md
when changing the tool registration, environment contract or verification steps.
