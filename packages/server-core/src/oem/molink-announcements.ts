/**
 * OEM: the "What's New" panel shows MoLink website announcements.
 *
 * Fetches GET /api/status on demand and caches the last good feed under the
 * config dir so the panel still opens offline. Falls back to Craft's bundled
 * release notes only when nothing has ever been fetched.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import {
  announcementsMarkdown,
  announcementsVersion,
  fetchAnnouncements,
  type MolinkAnnouncementFeed,
} from '@molink/oem/announcements'
import type { FetchLike } from '@molink/oem/relay'

export interface MolinkAnnouncementsDeps {
  fetchImpl?: FetchLike
  cachePath?: string
  /** Craft's bundled notes, used only when there is neither network nor cache. */
  fallbackMarkdown?: () => string
  fallbackVersion?: () => string | undefined
}

// Resolved lazily: importing this module must not pin CONFIG_DIR.
function defaultCachePath(): string {
  const { CONFIG_DIR } = require('@craft-agent/shared/config/paths') as typeof import('@craft-agent/shared/config/paths')
  return join(CONFIG_DIR, 'molink-announcements.json')
}

function readCache(path: string): MolinkAnnouncementFeed | null {
  try {
    if (!existsSync(path)) return null
    const parsed = JSON.parse(readFileSync(path, 'utf-8')) as MolinkAnnouncementFeed
    return Array.isArray(parsed?.items) ? parsed : null
  } catch {
    return null
  }
}

function writeCache(path: string, feed: MolinkAnnouncementFeed): void {
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(feed), 'utf-8')
  } catch {
    // Cache is best-effort.
  }
}

async function loadFeed(deps: MolinkAnnouncementsDeps): Promise<MolinkAnnouncementFeed | null> {
  const cachePath = deps.cachePath ?? defaultCachePath()
  try {
    const feed = await fetchAnnouncements(deps.fetchImpl ?? fetch)
    writeCache(cachePath, feed)
    return feed
  } catch {
    return readCache(cachePath)
  }
}

export async function getMolinkAnnouncementsMarkdown(deps: MolinkAnnouncementsDeps = {}): Promise<string> {
  const feed = await loadFeed(deps)
  if (!feed) return deps.fallbackMarkdown?.() ?? announcementsMarkdown({ enabled: true, items: [] })
  return announcementsMarkdown(feed)
}

export async function getMolinkAnnouncementsVersion(deps: MolinkAnnouncementsDeps = {}): Promise<string | undefined> {
  const feed = await loadFeed(deps)
  if (!feed) return deps.fallbackVersion?.()
  return announcementsVersion(feed)
}
