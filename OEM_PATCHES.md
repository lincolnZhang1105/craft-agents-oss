# OEM_PATCHES — MoLink Agent

MoLink Agent is Craft Agents (github.com/craft-ai-agents/craft-agents-oss, Apache-2.0)
rebranded for the MoLink relay (https://getmolinkapi.com). This file lists every change to
upstream code so an upgrade is a merge plus a checklist, not archaeology.

- Base: upstream `v0.16.5` (`cfe64f49`). Branch: `molink`. Remote `upstream` is pull-only;
  **nothing is pushed anywhere** (see "Upgrading").
- Our own code lives outside upstream files:
  - `packages/molink-oem/` (`@molink/oem`): brand constants, relay client, login, account
    service, i18n fix, image source definitions. Unit tests: `bun test packages/molink-oem/src`.
  - `packages/server-core/src/oem/`: RPC handlers and the built-in image source wiring.
  - `apps/electron/src/renderer/oem/`: login step, account menu, balance chip, group menu, logo.
    Daily check-in uses the existing account RPC bridge and a single HTTPS
    frame exception in `apps/electron/src/renderer/index.html` for Turnstile.
  - `apps/electron/resources/oem/`: logo, `mcp/molink-image/server.mjs` (image MCP server).
  - `oem/scripts/rebrand.ts`: the scripted rebrand pass.
  - `oem/windows-startup/`: standalone Windows launcher and recovery tests. See [build and test instructions](oem/windows-startup/README.md).
- Every hand edit in an upstream file carries an `// OEM:` (or `# OEM:`) comment.
  `grep -rn "OEM" --include=*.ts --include=*.tsx --include=*.yml --include=*.ps1 --include=*.sh apps packages`
  lists them; the table below must match that list.

## 1. Scripted rebrand (`oem/scripts/rebrand.ts`)

Idempotent; run after every upstream merge, then `--check` must print `rebrand: clean`.

```
bun oem/scripts/rebrand.ts          # apply
bun oem/scripts/rebrand.ts --check  # verify (CI-style, exits non-zero when work is pending)
```

| Rule | What changes | Where |
|---|---|---|
| config dir | `.craft-agent` → `.molink-agent` | sources, tests, bundled docs |
| deep link scheme | `craftagents://` → `molink-workbench://` | TS under `apps/*/src`, `packages/*/src` (not `molink-oem`) |
| agent identity | how the agent names itself / the app | `packages/shared/src/prompts/system.ts` (links upstream reference material without changing the assistant identity) |
| commit trailer | `Co-Authored-By: MoLink Agent <noreply@getmolinkapi.com>` | `system.ts` + its test |
| product names | user-visible "Craft Agents" strings | renderer pages/menus/notifications listed in the script |
| backend label | "Craft Agents Backend" → "MoLink" | provider icons, AI settings, model picker, Pi and server connection setup |
| recovery instructions | app name in static errors | agent errors, Pi and remote browser diagnostics |
| mcp client name | `craft-agent` → `molink-workbench` | `packages/shared/src/mcp/client.ts` |

Excluded on purpose: README, LICENSE, release notes, Dockerfile, install scripts, upstream docs
URLs (attribution stays).

## 2. Hand patches (`// OEM:`)

### Identity, config dir, updates

Windows upgrades from Workbench recognize the old executable only in the registered
installation directory. Keep the app ID, updater feed, installer URL, protocol,
launcher name and configuration directory unchanged. The main process restores
the legacy Chromium profile via `oem/profile.ts`. Existing group keys match either
name while newly created keys use MoLink Agent. Keep browser authorization compatible
with the server's existing client ID. Re-run installer, launcher and brand tests
after rebasing these hooks.
| File | Change |
|---|---|
| `packages/shared/src/config/paths.ts` | `DEFAULT_CONFIG_DIR_NAME = '.molink-agent'` |
| `packages/shared/src/interceptor-common.ts` | `.molink-agent` literal (no shared import there) |
| `packages/session-tools-core/src/handlers/config-validate.ts` | `.molink-agent` literal |
| `apps/electron/electron-builder.yml` | appId `com.getmolinkapi.workbench`, productName, copyright with attribution, generic publish URL `https://getmolinkapi.com/downloads/workbench`, artifact names, DMG title, NSIS zh_CN + shortcut names, PortableGit extraResource, signing/notarize notes |
| `apps/electron/package.json` | package name, description, author, homepage and release version (kept in sync with `bun.lock`) |
| `apps/electron/scripts/afterPack.cjs` + `apps/electron/resources/installer.nsh` | MoLink OEM Windows builds embed matching recovery data into `MoLinkLauncher.exe` before signing. NSIS shows a nonblocking notice only during explicit silent restarts. Keep the stock --force-run relaunch. NSIS migrates both shortcuts, the finish page and update relaunch to this launcher. To remove it, restore direct Electron targets and remove the build call together. |
| `apps/electron/src/main/index.ts` | `app.setName(PRODUCT_NAME)`, Windows AppUserModelId; bundled Bun lookup also at `resources/vendor/bun` (Windows extraResource; upstream never found it); bundled Git Bash fallback |
| `apps/electron/electron-builder.yml` (win `files`) + `apps/electron/scripts/afterPack.cjs` | installer slimming: `!vendor/**/*` stops a second PortableGit/Bun copy in `resources/app/vendor`; afterPack (win32) deletes the leftover `resources/app/vendor` when `resources/vendor/bun/bun.exe` exists. 0.16.5: 508 MB → 370 MB |
| `apps/electron/scripts/build-win.ps1` | also builds and copies the Pi agent server bundle into `resources/pi-agent-server` (MoLink groups run on the Pi backend; without it every send threw "piServerPath not configured" — the Windows script builds main via esbuild and skipped `buildSubprocessServers`/`copyPiAgentServer` from `scripts/build/common.ts`). 0.16.3–0.16.6 affected |
| `apps/electron/scripts/build-win.ps1` | also downloads uv 0.10.6 (checksum verified, same version as `scripts/build/common.ts`) into `resources/bin/win32-x64/uv.exe`. The document-tool wrappers (`pdf-tool`, `docx-tool`, `pptx-tool`, `xlsx-tool`, `markitdown`, `img-tool`) run `"%CRAFT_UV%" run --python 3.12 …` and fall back to bare `uv` on PATH, which a Windows user does not have, so reading a PDF failed. 0.16.3–0.16.7 affected. First use downloads the Python deps (~20 MB) into the user's own cache and needs network |
| `apps/electron/src/main/auto-update.ts` | `autoUpdater.setFeedURL(UPDATE_FEED_URL)` at runtime, so no feed file can point back at Craft. About reports the installed app version used by the updater, independent of the shared package version. The packaged app binds the single timer in `src/main/oem/update-schedule.ts` to suspend, resume, quit and updater state. Keep the Windows ready state gated on the verified download event. |
| Windows restart after download | `installUpdate()` calls `quitAndInstall(IS_WINDOWS, true)`. Preserve assisted setup for manual installs. In `resources/installer.nsh`, `customInit` handles older clients missing `/S` and checks the directory selected by `initMultiUser`. If reverting, remove that macro and restore the upstream first argument together. Test with `powershell.exe -NoProfile -File oem/windows-startup/installer.test.ps1`. |
| `apps/electron/src/renderer/components/app-shell/UpdateBanner.tsx` and `hooks/useUpdateChecker.ts` | Announce automatic download retries and report errors on a manual check. |
| `apps/electron/resources/icon.{ico,icns,png}`, `source.png`, `src/renderer/oem/molink-logo.png` | MoLink icon from the site's 768 px logo (`getmolinkapi.com/assets/molink-logo.png`): rounded tile cropped out, upscaled to 1024 px; Windows/PNG full-bleed, icns on Apple's 824/1024 grid. `resources/Assets.car` (Craft's macOS 26 Liquid Glass icon) deleted, so `afterPack.cjs` skips it and macOS uses `icon.icns`; to get Liquid Glass back, build a MoLink `icon.icon` and compile it with `actool` on a Mac |

### Check-in frame isolation

`window-manager.ts` ignores aborted navigation and subframe failures for
workspace recovery. An exact verification URL failure notifies only the owning
window. `preload/bootstrap.ts` relays the empty signal to DailyCheckin via
`src/oem/checkin-frame.ts`. When upgrading, keep the upstream main-frame guard
if present and retain just the MoLink failure notification and retry UI.

### Windows tray and startup

Craft v0.16.5 had no Electron tray. The fork owns the Windows controller under
`apps/electron/src/main/oem`, its narrow bridge in `src/oem` and the task and
settings adapters under `src/renderer/oem`. The upstream touch points are
`main/index.ts`, `main/window-manager.ts`, `main/deep-link.ts`,
`main/notifications.ts`, `preload/bootstrap.ts`, `renderer/App.tsx`,
`renderer/pages/settings/AppSettingsPage.tsx` and the OEM installer include.
Check the OEM READMEs and run `bun test ./apps/electron/src/main/oem ./apps/electron/src/renderer/oem`.

Keep a potential public change on clean Craft sources. The reusable part is
close/restore, opt-in login, explicit quit and update safety with tests. Keep
account data, launcher, branding, task projections and update feed in MoLink.
Review Craft issues and PRs before drafting any change. No automated publishing.

On an incoming tag, review matches and release notes even if Git reports a clean
merge. Compare last-window behavior, Ctrl+W, multiple windows, deep links, quit,
updater handoff, login paths and uninstall. Use one owner for each lifecycle.
If Craft covers these cases, remove the corresponding hooks and policy together,
migrate the opt-out and launcher entry, and adapt only the missing MoLink menu
items. Verify exactly one tray, one startup entry and one completion notification.

### Login vs the 30 s RPC timeout
Every renderer→server RPC times out after 30 s (`REQUEST_TIMEOUT_MS`), but browser login waits for the user, then signs in (account, groups, first group key, model probes). 0.16.6: `molink:startLogin` / `molink:signInWithToken` return at once; the renderer long-polls the new `molink:waitLogin` (20 s windows) via `apps/electron/src/renderer/oem/molink-login.ts`; `packages/molink-oem/src/login-coordinator.ts` owns the session. Model probing is capped at 12 s total (10 s per request).

| File | Change |
|---|---|
| `packages/shared/src/protocol/channels.ts`, `routing.ts` | `molink:waitLogin` |
| `apps/electron/src/transport/channel-map.ts`, `apps/electron/src/shared/types.ts` | `molinkWaitLogin`; start/token sign-in now return `void` |

### Announcements (What's New → MoLink 公告)
| File | Change |
|---|---|
| `packages/server-core/src/handlers/rpc/system.ts` | `releaseNotes.GET` / `GET_LATEST_VERSION` return MoLink website announcements (`/api/status` `announcements`, via `server-core/src/oem/molink-announcements.ts`, cached offline); empty feed on first offline use |
| `apps/electron/src/renderer/components/app-shell/AppShell.tsx` | Pass existing settings, hotkey and announcement actions to the account row. Keep the unread check every 30 minutes. Restore footer links and their keyboard stops on removal, drop the account visibility provider. |
| `packages/molink-oem/src/i18n.ts` | Chinese and English account menu, announcement and sign-out strings. |

### Language (Windows zh-CN picked Japanese)
Root cause: i18next's `getBestMatchFromCodes` scans the whole OS language list
(`zh-Hans-CN, en-US, ja…`) for an exact supported code, so `ja` wins, then the detector caches it.

| File | Change |
|---|---|
| `packages/shared/src/i18n/setupI18n.ts` | `fallbackLng: 'zh-Hans'`, detection order `['localStorage']` only, MoLink strings via `addResourceBundle`. Brand bundled strings with `workbenchMessages` before interpolation. Test all locales with `bun test --isolate ./oem/scripts/branding.test.ts`. |
| `CraftAgentsSymbol.tsx`, `AddWorkspaceStep_ConnectRemote.tsx`, `shared/src/auth/callback-page.ts` | Reuse the MoLink mark, localized remote workspace description and product name on OAuth return. Keep the original licenses and external source names. |
| `apps/electron/src/renderer/main.tsx` | `repairCachedLanguage()` before i18n init (clears a cached non-zh value once) |
| `apps/electron/src/renderer/pages/settings/AppearanceSettingsPage.tsx` | Preserve `markLanguageUserPicked()` and the existing light, dark and system modes. Unwrap `AdvancedColors` to restore inline presets and workspace overrides. |

### MoLink account RPC
| File | Change |
|---|---|
| `packages/shared/src/protocol/channels.ts` | `molink:*` channels |
| `packages/shared/src/protocol/routing.ts` | route `molink:*` to the server |
| `packages/server-core/src/handlers/rpc/index.ts` | `registerMolinkHandlers(...)` |
| `apps/electron/src/transport/channel-map.ts` | `molink*` ElectronAPI methods |
| `apps/electron/src/shared/types.ts` | their types |
| `apps/electron/src/main/handlers/__tests__/registration-profiles.test.ts` | registers the molink module |
| `packages/{shared,server-core,ui}/package.json`, `apps/electron/package.json` | `@molink/oem` dependency; server-core export `./oem/*` |

### Onboarding, model picker, balance
| File | Change |
|---|---|
| `apps/electron/src/renderer/hooks/useOnboarding.ts` | first step `molink-login`; Git Bash and provider-select exits return there; `handleMolinkSignedIn`, `handleUseOtherProvider` |
| `apps/electron/src/renderer/components/onboarding/OnboardingWizard.tsx` | renders `MolinkLoginStep` |
| `apps/electron/src/renderer/App.tsx` | passes the two handlers |
| `apps/electron/src/renderer/components/app-shell/input/model-picker-helpers.ts` (+ test) | "MoLink 分组" bucket first; backend bucket renamed "Other" |
| `apps/electron/src/renderer/components/app-shell/input/ComposerModelMenu.tsx` | appends `MolinkGroupMenuSection`; no `ANTHROPIC_MODELS` fallback for MoLink |
| `apps/electron/src/renderer/components/app-shell/input/useModelPickerState.ts` | counts unconnected groups; no Claude fallback for MoLink |
| `apps/electron/src/renderer/components/app-shell/input/FreeFormInput.tsx` | `MolinkBalanceChip` uses the shared store and hides when the account row is visible. |
| `apps/electron/src/renderer/components/app-shell/SidebarPane.tsx` | Pin `MolinkAccountRow` and forward keyboard props. The OEM menu contains account actions, announcements, language, theme and settings. Remove the row and `accountActions` with the AppShell integration. |
| `apps/electron/src/renderer/index.css` | Include renderer OEM components in the Tailwind scan. |
| `packages/shared/src/config/llm-connections.ts` | `findSmallModel` → `pickMiniModel` for MoLink connections |

### Reasoning effort

- `packages/molink-oem/src/reasoning.ts` supplies the shared model policy for account sync, both pickers and Pi.
- `useModelPickerState.ts` ignores legacy disabled flags for MoLink groups. `ComposerModelMenu.tsx` and `CompactModelSelector.tsx` use `renderer/oem/thinking-menu.ts` for relay-specific labels.
- `packages/pi-agent-server/src/index.ts` uses `oem/reasoning.ts` on registration, session creation, model switches and effort changes. Remove those hooks together to detach. Verify every effort via the offline Pi payload test after upstream SDK changes.

### Built-in image generation (MCP source `molink-image`)
| File | Change |
|---|---|
| `packages/server-core/src/sessions/SessionManager.ts` | `ensureMolinkImageSource()` on session create (seeds new workspaces) |
| `packages/server-core/src/sources/build-servers.ts` | `applyMolinkImageEnv()` injects the session group's key, base URL and session dir into the image server env (never written to disk) |
| `packages/shared/src/mcp/mcp-pool.ts` | 180 s call timeout for `molink-image` (SDK default 60 s); reconnect a stdio server when its env changed (group switch) |
| `packages/shared/src/agent/pi-agent.ts` | inline image attachments also get `[Stored at: …]`, so `edit_image` can find the file |

### Windows Bash in Pi sessions

| File | Change |
|---|---|
| `packages/pi-agent-server/src/index.ts` | Registers `src/oem/bash.ts` inside the existing tool hooks. Pi needs an explicit `shellPath` for the Git Bash selected by Electron. Test with `bun test ./packages/pi-agent-server/src/oem`. |

### Windows / macOS packaging
| File | Change |
|---|---|
| `apps/electron/scripts/build-win.ps1` | downloads PortableGit (`MOLINK_PORTABLE_GIT_VERSION/URL/SHA256` overridable) to `vendor/git`; unsigned-build warning (signs only with `CSC_LINK` + `CSC_KEY_PASSWORD`) |
| `packages/server-core/src/handlers/rpc/system.ts` | bundled `resources\git\bin\bash.exe` checked first |
| `apps/electron/scripts/build-dmg.sh` | product name, DMG name; `-c.mac.notarize=true` when `APPLE_ID`/`APPLE_TEAM_ID`/`APPLE_APP_SPECIFIC_PASSWORD` are set (upstream's `NOTARIZE=true` did nothing); unsigned build when no `APPLE_SIGNING_IDENTITY` |

## 3. Building

Windows (on Windows, from the repo root):
```
powershell -ExecutionPolicy Bypass -File apps/electron/scripts/build-win.ps1
```
Optional signing: `CSC_LINK` (path or base64 of the .pfx), `CSC_KEY_PASSWORD`.

Behind a broken proxy (electron-builder's Go helper reads the Windows proxy setting even when
it is disabled, then fails with `proxyconnect tcp 127.0.0.1:7890`), package from local copies:
```
npx electron-builder --win --x64 -c.electronDist=<unzipped electron-v39.2.7-win32-x64>
```
with `ELECTRON_BUILDER_NSIS_DIR` / `ELECTRON_BUILDER_NSIS_RESOURCES_DIR` pointing at unpacked
`nsis-3.0.4.1` / `nsis-resources-3.4.1`, and `winCodeSign-2.6.0` unpacked into
`%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0`.

macOS (must run on a Mac):
```
bash apps/electron/scripts/build-dmg.sh arm64
```
Signing: `APPLE_SIGNING_IDENTITY="Developer ID Application: <name> (<TEAM>)"`.
Notarization: `APPLE_ID`, `APPLE_TEAM_ID`, `APPLE_APP_SPECIFIC_PASSWORD`.
Do not use `--upload`: it targets Craft's S3. Publish `release/*` (installer, `latest*.yml`,
blockmap) to `https://getmolinkapi.com/downloads/workbench/` instead.

## 4. Upgrading to a new upstream release

```
git fetch upstream --tags
bun oem/scripts/check-upstream-tray.ts vX.Y.Z
git checkout molink
git merge vX.Y.Z           # resolve conflicts; every OEM site above is a candidate
bun install
bun oem/scripts/rebrand.ts && bun oem/scripts/rebrand.ts --check
bun test packages/molink-oem/src packages/server-core/src/oem
bun run typecheck           # or per package: bunx tsc --noEmit -p <pkg>
```
Then check the table above still matches `grep -rn OEM`, and bump `packages/molink-oem/package.json`
to the upstream version. Never `git push` (any remote) and never push to `upstream`.
