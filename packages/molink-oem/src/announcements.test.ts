import { describe, expect, test } from 'bun:test'
import { announcementsMarkdown, announcementsVersion, fetchAnnouncements, parseAnnouncements } from './announcements.ts'
import type { FetchLike } from './relay.ts'

const status = {
  success: true,
  data: {
    announcements_enabled: true,
    announcements: [
      { id: 11, content: '低倍率分组开放', publishDate: '2026-11-24T01:42:31.632Z', type: 'success', extra: '' },
      { id: 12, content: '**充值系统升级**', publishDate: '2026-12-08T01:34:27.839Z', type: 'error', extra: '' },
      { id: 13, content: '   ', publishDate: '2026-12-09T00:00:00Z' },
      { id: 14, content: '无日期公告' },
    ],
  },
}

describe('parseAnnouncements', () => {
  test('sorts newest first, drops empty entries, keeps undated last', () => {
    const feed = parseAnnouncements(status)
    expect(feed.enabled).toBe(true)
    expect(feed.items.map((i) => i.id)).toEqual([12, 11, 14])
  })

  test('disabled announcements yield no items', () => {
    const feed = parseAnnouncements({ data: { ...status.data, announcements_enabled: false } })
    expect(feed).toEqual({ enabled: false, items: [] })
  })

  test('rejects a response without data', () => {
    expect(() => parseAnnouncements({ success: false })).toThrow()
  })
})

describe('announcementsMarkdown / version', () => {
  test('renders each announcement under its UTC+8 date', () => {
    const md = announcementsMarkdown(parseAnnouncements(status))
    expect(md.startsWith('# MoLink 公告')).toBe(true)
    expect(md).toContain('**2026-12-08 09:34**\n\n**充值系统升级**')
    expect(md.indexOf('充值系统升级')).toBeLessThan(md.indexOf('低倍率分组开放'))
    expect(md.split('\n---\n').length).toBe(3)
  })

  test('empty feed says so', () => {
    expect(announcementsMarkdown({ enabled: true, items: [] })).toContain('暂无公告')
    expect(announcementsVersion({ enabled: true, items: [] })).toBeUndefined()
  })

  test('version changes when the newest announcement is edited', () => {
    const a = announcementsVersion(parseAnnouncements(status))
    const edited = structuredClone(status)
    edited.data.announcements[1]!.content = '**充值系统升级完成**'
    expect(announcementsVersion(parseAnnouncements(edited))).not.toBe(a)
  })
})

describe('fetchAnnouncements', () => {
  test('reads the public status endpoint without credentials', async () => {
    let seen: { url: string; auth: string | null } | undefined
    const fetchImpl: FetchLike = async (input, init) => {
      seen = { url: input, auth: new Headers(init?.headers).get('authorization') }
      return new Response(JSON.stringify(status))
    }
    const feed = await fetchAnnouncements(fetchImpl, 'https://relay.test')
    expect(seen).toEqual({ url: 'https://relay.test/api/status', auth: null })
    expect(feed.items).toHaveLength(3)
  })

  test('HTTP errors throw', async () => {
    const fetchImpl: FetchLike = async () => new Response('down', { status: 502 })
    await expect(fetchAnnouncements(fetchImpl, 'https://relay.test')).rejects.toThrow('502')
  })
})
