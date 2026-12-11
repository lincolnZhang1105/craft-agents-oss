import { describe, expect, it } from 'bun:test'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { FetchLike } from '@molink/oem/relay'
import { getMolinkAnnouncementsMarkdown, getMolinkAnnouncementsVersion } from './molink-announcements'

const ok: FetchLike = async () => new Response(JSON.stringify({
  data: { announcements_enabled: true, announcements: [{ id: 3, content: '新模型上线', publishDate: '2026-12-01T00:00:00Z' }] },
}))
const down: FetchLike = async () => { throw new Error('offline') }

describe('MoLink announcements for What\'s New', () => {
  it('shows website announcements and caches them for offline use', async () => {
    const cachePath = join(mkdtempSync(join(tmpdir(), 'molink-ann-')), 'cache.json')
    const fallbackMarkdown = () => 'BUNDLED'
    expect(await getMolinkAnnouncementsMarkdown({ fetchImpl: ok, cachePath, fallbackMarkdown })).toContain('新模型上线')
    const offline = await getMolinkAnnouncementsMarkdown({ fetchImpl: down, cachePath, fallbackMarkdown })
    expect(offline).toContain('新模型上线')
    expect(await getMolinkAnnouncementsVersion({ fetchImpl: down, cachePath })).toStartWith('molink:3:')
  })

  it('falls back to bundled release notes with neither network nor cache', async () => {
    const cachePath = join(mkdtempSync(join(tmpdir(), 'molink-ann-')), 'cache.json')
    expect(await getMolinkAnnouncementsMarkdown({ fetchImpl: down, cachePath, fallbackMarkdown: () => 'BUNDLED' })).toBe('BUNDLED')
    expect(await getMolinkAnnouncementsVersion({ fetchImpl: down, cachePath, fallbackVersion: () => '0.16.3' })).toBe('0.16.3')
  })
})
