# Pending Release Notes

This file accumulates release notes for the next unreleased version. PRs that add user-visible behavior should append a bullet to the relevant section here. Versioned files (`X.Y.Z.md`) are owned by the release skill — never create them in feature commits. The in-app loader only reads `X.Y.Z.md` files, so this file is never shown to users.

## Features

## Improvements

## Bug Fixes

- **Windows commands** — MoLink chats now use the Git Bash included with Workbench when Git for Windows is not installed separately.

- **Windows startup recovery** — Desktop and Start Menu shortcuts now restore missing or damaged Electron data files before opening Workbench. If a file is locked or the installation is incomplete, you can retry or download the installer without uninstalling first.

## Breaking Changes
