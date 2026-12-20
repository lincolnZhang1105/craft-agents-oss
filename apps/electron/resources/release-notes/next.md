# Pending Release Notes

This file accumulates release notes for the next unreleased version. PRs that add user-visible behavior should append a bullet to the relevant section here. Versioned files (`X.Y.Z.md`) are owned by the release skill — never create them in feature commits. The in-app loader only reads `X.Y.Z.md` files, so this file is never shown to users.

## Features

- MoLink users can choose the reasoning effort for supported models in the model picker, or leave it at the model default.
- **MoLink account** — See your sign-in status and available balance at the bottom of the sidebar. Open the row to view groups, refresh your account, sign in again or top up.

## Improvements

- MoLink Workbench is now MoLink Agent. Your existing sessions, account and Windows update channel stay in place.

- **Windows updates** — When you choose to restart and update, a notice stays visible while the installer extracts files. Workbench opens automatically afterwards.
- **MoLink identity** — Workbench now uses the MoLink icon and product name throughout the start screen, menus and sign-in flow. Offline announcements show the last saved MoLink feed.

- **Update reminders** — Workbench checks for updates every 30 minutes and after waking up. Failed checks and downloads are retried automatically.

## Bug Fixes

- **Daily check-in** — A failed verification frame no longer reloads your workspace. Retry from the account menu without losing your place in chat.

- **Windows commands** — MoLink chats now use the Git Bash included with Workbench when Git for Windows is not installed separately.

- **Windows startup recovery** — Desktop and Start Menu shortcuts now restore missing or damaged Electron data files before opening Workbench. If a file is locked or the installation is incomplete, you can retry or download the installer without uninstalling first.

## Breaking Changes
