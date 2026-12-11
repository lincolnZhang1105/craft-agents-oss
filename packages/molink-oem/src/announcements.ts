/**
 * MoLink announcements: the in-app "What's New" panel shows the relay
 * website's announcements (new-api console → announcements) instead of
 * Craft's bundled release notes.
 *
 * Source: GET /api/status (public, no login) ->
 *   { data: { announcements_enabled, announcements: [{ id, content, publishDate, type, extra }] } }
 * `content` is Markdown, the same text the website dashboard renders.
 */

import { MOLINK_ORIGIN } from './brand.ts'
import type { FetchLike } from './relay.ts'

export interface MolinkAnnouncement {
  id: number | string
  content: string
  publishDate?: string
  type?: string
  extra?: string
}

export interface MolinkAnnouncementFeed {
  enabled: boolean
  items: MolinkAnnouncement[]
}

/** Newest first; undated entries keep their order after dated ones. */
export function parseAnnouncements(payload: unknown): MolinkAnnouncementFeed {
  const data = (payload as { data?: Record<string, unknown> } | null)?.data
  if (!data || typeof data !== 'object') throw new Error('MoLink status response has no data')
  const enabled = data.announcements_enabled !== false
  const raw = Array.isArray(data.announcements) ? data.announcements : []
  const items = raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item, index) => ({
      index,
      item: {
        id: typeof item.id === 'number' || typeof item.id === 'string' ? item.id : index,
        content: typeof item.content === 'string' ? item.content.trim() : '',
        publishDate: typeof item.publishDate === 'string' ? item.publishDate : undefined,
        type: typeof item.type === 'string' ? item.type : undefined,
        extra: typeof item.extra === 'string' ? item.extra : undefined,
      } satisfies MolinkAnnouncement,
    }))
    .filter(({ item }) => item.content.length > 0)
    .sort((a, b) => {
      const ta = a.item.publishDate ? Date.parse(a.item.publishDate) : NaN
      const tb = b.item.publishDate ? Date.parse(b.item.publishDate) : NaN
      if (Number.isNaN(ta) && Number.isNaN(tb)) return a.index - b.index
      if (Number.isNaN(ta)) return 1
      if (Number.isNaN(tb)) return -1
      return tb - ta || a.index - b.index
    })
    .map(({ item }) => item)
  return { enabled, items: enabled ? items : [] }
}

export async function fetchAnnouncements(
  fetchImpl: FetchLike = fetch,
  origin: string = MOLINK_ORIGIN,
  timeoutMs = 10_000,
): Promise<MolinkAnnouncementFeed> {
  const response = await fetchImpl(`${origin}/api/status`, { signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`MoLink status HTTP ${response.status}`)
  return parseAnnouncements(await response.json())
}

/**
 * Marker the renderer compares with its last-seen value to show the unread
 * dot. Changes whenever the newest announcement is added or edited.
 */
export function announcementsVersion(feed: MolinkAnnouncementFeed): string | undefined {
  const newest = feed.items[0]
  if (!newest) return undefined
  return `molink:${newest.id}:${newest.publishDate ?? ''}:${newest.content.length}`
}

function formatDate(iso: string | undefined): string {
  if (!iso) return ''
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return ''
  // Fixed UTC+8 so every client shows the date the site operator published it.
  const d = new Date(time + 8 * 3600_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

/** One Markdown document for the panel: each announcement under its date. */
export function announcementsMarkdown(feed: MolinkAnnouncementFeed, title = 'MoLink 公告'): string {
  if (feed.items.length === 0) return `# ${title}\n\n暂无公告。`
  const sections = feed.items.map((item) => {
    const date = formatDate(item.publishDate)
    const extra = item.extra?.trim() ? `\n\n${item.extra.trim()}` : ''
    return `${date ? `**${date}**\n\n` : ''}${item.content}${extra}`
  })
  return `# ${title}\n\n${sections.join('\n\n---\n\n')}`
}
