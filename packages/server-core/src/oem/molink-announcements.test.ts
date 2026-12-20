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
    expect(await getMolinkAnnouncementsMarkdown({ fetchImpl: ok, cachePath })).toContain('新模型上线')
    const offline = await getMolinkAnnouncementsMarkdown({ fetchImpl: down, cachePath })
    expect(offline).toContain('新模型上线')
    expect(await getMolinkAnnouncementsVersion({ fetchImpl: down, cachePath })).toStartWith('molink:3:')
  })

  it('shows an empty MoLink feed on first offline launch, with no upstream badge', async () => {
    const cachePath = join(mkdtempSync(join(tmpdir(), 'molink-ann-')), 'cache.json')
    expect(await getMolinkAnnouncementsMarkdown({ fetchImpl: down, cachePath })).toContain('MoLink 公告')
    expect(await getMolinkAnnouncementsVersion({ fetchImpl: down, cachePath })).toBeUndefined()
  })
})
