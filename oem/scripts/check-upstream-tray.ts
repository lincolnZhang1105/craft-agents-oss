/**
 * Check an unmodified Craft revision BEFORE merging. This is a review prompt,
 * not a feature detector: a renamed API or a native module may need manual review.
 */
import { spawnSync } from 'node:child_process'

const ref = process.argv[2] || 'upstream/main'
const resolved = spawnSync('git', ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], { encoding: 'utf8' })
if (resolved.status !== 0) {
  console.error('Cannot read Craft revision. Fetch the upstream tag first.', ref)
  process.exit(2)
}
const sha = resolved.stdout.trim()
const patterns = [
  '(^|[^[:alnum:]_])Tray([^[:alnum:]_]|$)',
  '(close|minimize|hide|send)ToTray|systemTray|trayIcon|createTray|setupTray',
  '(set|get)LoginItemSettings|openAtLogin|startOnLogin|startAtLogin|launchAtLogin',
]
const result = spawnSync('git', ['grep', '-n', '-i', '-E', patterns.join('|'), sha, '--',
  'apps/electron/src', 'apps/electron/resources/installer.nsh', 'apps/electron/electron-builder.yml',
  ':(exclude)*.lock', ':(exclude)*.svg', ':(exclude)*.map'], { encoding: 'utf8' })
if (result.status === 1) {
  console.log('No tray or login-item match in', ref, sha)
  process.exit(0)
}
if (result.status !== 0) {
  console.error('Unable to audit Craft sources.', result.error || result.stderr)
  process.exit(2)
}
console.error('Review Craft tray or startup changes before merging. See OEM_PATCHES.md.')
console.error(result.stdout.trim().split('\n').slice(0, 30).map(line => line.slice(0, 200)).join('\n'))
process.exit(1)
