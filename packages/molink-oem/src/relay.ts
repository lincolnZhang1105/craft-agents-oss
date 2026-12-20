/**
 * MoLink relay (new-api rc.52) client. Pure fetch logic, no Craft imports, so
 * it runs in the Electron main process, server-core and tests alike.
 *
 * Endpoints (measured against getmolinkapi.com, new-api rc.52):
 * - GET  /api/user/self/groups   PAT scope profile:read  -> { data: { [group]: { ratio, desc } } }
 * - GET  /api/user/self          PAT scope profile:read  -> { data: { quota, used_quota, group, username, ... } }
 * - GET  /api/status             public                  -> { data: { quota_per_unit, oem_monthly_checkin_active, ... } }
 * - GET  /api/token/?p&size      PAT scope api_key:read  -> { data: { items: Token[] } } (masked keys)
 * - POST /api/token/             PAT scope api_key:write -> { success } (no key returned)
 * - POST /api/token/:id/key      PAT scope api_key:reveal-> { data: { key } } (without the sk- prefix)
 * - GET  /v1/models              API key                 -> { data: [{ id, ... }] }
 */

import { MOLINK_ORIGIN, PRODUCT_NAME } from './brand.ts'

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export interface MolinkGroup {
  name: string
  description: string
  /** Billing ratio as reported; `auto` for the auto group. */
  ratio: number | string
}

export interface MolinkAccount {
  userId: number
  username: string
  displayName: string
  group: string
  quota: number
  usedQuota: number
  /** Remaining balance in USD, from quota / quota_per_unit. */
  balanceUsd: number
}

export interface MolinkToken {
  id: number
  name: string
  group: string
  status: number
}

export type CheckinResult =
  | { state: 'available'; turnstile: boolean }
  | { state: 'checked'; rewardUsd: number }
  | { state: 'disabled' | 'authorize' | 'error' | 'limited' }

/** Name of the hidden per-group API key the client owns. */
export const CLIENT_TOKEN_PREFIX = PRODUCT_NAME + ' · '

/** new-api rejects token names over 50 characters. */
export function clientTokenName(group: string): string {
  return `${CLIENT_TOKEN_PREFIX}${group}`.slice(0, 50)
}

export class MolinkRelayError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message)
    this.name = 'MolinkRelayError'
  }
  /** The access token is gone, expired or revoked: the user must sign in again. */
  get isAuthError(): boolean {
    return this.status === 401
  }
}

interface Envelope<T> {
  success?: boolean
  message?: string
  code?: string
  data?: T
}

export interface MolinkRelayOptions {
  origin?: string
  fetch?: FetchLike
  timeoutMs?: number
}

export class MolinkRelayClient {
  private readonly origin: string
  private readonly fetchImpl: FetchLike
  private readonly timeoutMs: number

  constructor(private readonly accessToken: string, options: MolinkRelayOptions = {}) {
    this.origin = (options.origin ?? MOLINK_ORIGIN).replace(/\/+$/, '')
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init))
    this.timeoutMs = options.timeoutMs ?? 20_000
  }

  private async request<T>(method: string, path: string, body?: unknown, bearer = this.accessToken, challenge?: string): Promise<Envelope<T>> {
    const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${bearer}` }
    if (challenge) headers['X-MoLink-Turnstile'] = challenge
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await this.fetchImpl(`${this.origin}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      ...(challenge ? { redirect: 'error' as const } : {}),
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    let payload: Envelope<T> & { error?: { message?: string } }
    try {
      payload = (await response.json()) as typeof payload
    } catch {
      throw new MolinkRelayError(`MoLink returned HTTP ${response.status} without JSON`, response.status)
    }
    if (!response.ok || payload.success === false) {
      const message = payload.message || payload.error?.message || `HTTP ${response.status}`
      throw new MolinkRelayError(message, response.ok ? 400 : response.status, payload.code)
    }
    return payload
  }

  async checkin(action: 'status' | 'claim', accountId: number, challenge?: string): Promise<CheckinResult> {
    const claim = action === 'claim'
    try {
      const { data } = await this.request<{
        account_id: number; available: boolean; checked_in_today: boolean
        total_quota: number; quota_per_unit: number; turnstile: boolean
      }>(claim ? 'POST' : 'GET', '/api/user/oem/workbench/checkin',
        claim ? { account_id: accountId } : undefined, this.accessToken, challenge)
      if (data?.account_id !== accountId) return { state: 'error' }
      if (data.checked_in_today === true) {
        if (!Number.isSafeInteger(data.total_quota) || data.total_quota < 0 ||
          !Number.isFinite(data.quota_per_unit) || data.quota_per_unit <= 0) return { state: 'error' }
        return { state: 'checked', rewardUsd: data.total_quota / data.quota_per_unit }
      }
      if (claim || data.checked_in_today !== false) return { state: 'error' }
      return data.available ? { state: 'available', turnstile: data.turnstile === true } : { state: 'disabled' }
    } catch (error) {
      if (error instanceof MolinkRelayError) {
        if (error.status === 404) return { state: 'disabled' }
        if (error.status === 429) return { state: 'limited' }
        if (error.status === 401 || (error.status === 403 && error.code === 'ACCESS_TOKEN_SCOPE_DENIED')) {
          return { state: 'authorize' }
        }
        // Another window may have claimed today's reward. Never replay a write.
        if (claim && error.status === 409) {
          const current = await this.checkin('status', accountId)
          if (current.state === 'checked') return current
        }
      }
      return { state: 'error' }
    }
  }

  async listGroups(): Promise<MolinkGroup[]> {
    const { data } = await this.request<Record<string, { ratio?: number | string; desc?: string }>>('GET', '/api/user/self/groups')
    return Object.entries(data ?? {})
      .map(([name, info]) => ({ name, description: info?.desc || name, ratio: info?.ratio ?? 1 }))
      .sort((a, b) => sortGroups(a.name, b.name))
  }

  async getSiteSettings(): Promise<{ quotaPerUnit: number; checkinActive: boolean }> {
    const response = await this.fetchImpl(`${this.origin}/api/status`, { signal: AbortSignal.timeout(this.timeoutMs) })
    const payload = (await response.json().catch(() => ({}))) as Envelope<{
      quota_per_unit?: number; oem_monthly_checkin_active?: boolean
    }>
    const value = payload.data?.quota_per_unit
    return {
      quotaPerUnit: typeof value === 'number' && value > 0 ? value : 500_000,
      checkinActive: response.ok && payload.success !== false && payload.data?.oem_monthly_checkin_active === true,
    }
  }

  async getAccount(quotaPerUnit?: number): Promise<MolinkAccount> {
    const [self, unit] = await Promise.all([
      this.request<{ id?: number; username?: string; display_name?: string; group?: string; quota?: number; used_quota?: number }>('GET', '/api/user/self'),
      quotaPerUnit || this.getSiteSettings().then(site => site.quotaPerUnit),
    ])
    const data = self.data ?? {}
    const quota = Number(data.quota ?? 0)
    return {
      userId: Number(data.id ?? 0),
      username: data.username ?? '',
      displayName: data.display_name || data.username || '',
      group: data.group ?? '',
      quota,
      usedQuota: Number(data.used_quota ?? 0),
      balanceUsd: quota / unit,
    }
  }

  async listTokens(): Promise<MolinkToken[]> {
    const tokens: MolinkToken[] = []
    for (let page = 1; page <= 20; page++) {
      const { data } = await this.request<{ items?: Array<{ id: number; name: string; group?: string; status?: number }>; total?: number }>(
        'GET',
        `/api/token/?p=${page}&size=100`,
      )
      const items = data?.items ?? []
      for (const item of items) tokens.push({ id: item.id, name: item.name, group: item.group ?? '', status: item.status ?? 1 })
      if (items.length < 100 || (data?.total !== undefined && tokens.length >= data.total)) break
    }
    return tokens
  }

  async revealTokenKey(id: number): Promise<string> {
    const { data } = await this.request<{ key?: string }>('POST', `/api/token/${id}/key`)
    const key = data?.key
    if (!key) throw new MolinkRelayError('MoLink did not return the key', 500)
    return key.startsWith('sk-') ? key : `sk-${key}`
  }

  /**
   * Returns the API key of the client's hidden token for `group`, creating the
   * token when it does not exist yet. The token is unlimited and never expires;
   * existing Workbench keys remain usable under their original names.
   */
  async ensureGroupKey(group: string): Promise<{ tokenId: number; key: string; created: boolean }> {
    const name = clientTokenName(group)
    const legacyName = ('MoLink Workbench · ' + group).slice(0, 50)
    const findOwn = (tokens: MolinkToken[]) => {
      const matches = (t: MolinkToken) => t.group === group && t.status === 1
      return tokens.find(t => t.name === name && matches(t))
        ?? tokens.find(t => t.name === legacyName && matches(t))
    }
    let token = findOwn(await this.listTokens())
    let created = false
    if (!token) {
      await this.request('POST', '/api/token/', {
        name,
        group,
        expired_time: -1,
        remain_quota: 0,
        unlimited_quota: true,
        model_limits_enabled: false,
        model_limits: '',
        allow_ips: '',
        cross_group_retry: false,
      })
      created = true
      token = findOwn(await this.listTokens())
      if (!token) throw new MolinkRelayError('The new MoLink key could not be found', 500)
    }
    return { tokenId: token.id, key: await this.revealTokenKey(token.id), created }
  }

  /** Models usable with this group's key. */
  /**
   * True when `model` answers a 1-token chat request with this key. `/v1/models` lists every
   * model the group is priced for, including ones with no live channel right now (503), so the
   * default and the small model are checked before use. Costs at most a few tokens.
   */
  async probeChatModel(apiKey: string, model: string): Promise<boolean> {
    try {
      const response = await this.fetchImpl(`${this.origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] }),
        signal: AbortSignal.timeout(Math.min(this.timeoutMs, 10_000)),
      })
      await response.body?.cancel().catch(() => {})
      return response.ok
    } catch {
      return false
    }
  }

  async listModels(apiKey: string): Promise<string[]> {
    const response = await this.fetchImpl(`${this.origin}/v1/models`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    const payload = (await response.json().catch(() => ({}))) as { data?: Array<{ id?: string }>; error?: { message?: string } }
    if (!response.ok) throw new MolinkRelayError(payload.error?.message || `HTTP ${response.status}`, response.status)
    const ids = (payload.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string' && id.length > 0)
    return [...new Set(ids)].sort(sortModels)
  }
}

/** `default` first, `auto` last, others alphabetically. */
function sortGroups(a: string, b: string): number {
  const rank = (g: string) => (g === 'default' ? 0 : g === 'auto' ? 2 : 1)
  return rank(a) - rank(b) || a.localeCompare(b)
}

/** Image-only models go last; chat models stay alphabetical. */
function sortModels(a: string, b: string): number {
  return Number(isImageModel(a)) - Number(isImageModel(b)) || a.localeCompare(b)
}

/** Models that generate images and cannot drive an agent conversation. */
export function isImageModel(id: string): boolean {
  return /(^|[-_/])(gpt-image|dall-e|image|imagen|nano-banana|flux|seedream|midjourney|mj_|kling|jimeng)/i.test(id)
}

/** Embedding, audio, moderation and rerank models never drive a chat. */
export function isNonChatModel(id: string): boolean {
  return isImageModel(id) || /(embedding|embed|whisper|tts|moderation|rerank|transcribe|audio|realtime|sora|veo|seedance|video)/i.test(id)
}

/** Best default model for an agent session from a group's list. */
export function pickDefaultModel(models: string[]): string | undefined {
  const chat = models.filter((m) => !isNonChatModel(m))
  const preferences = [/claude.*opus/i, /claude.*sonnet/i, /^gpt-5(?!.*(mini|nano))/i, /gemini.*pro/i, /deepseek/i, /qwen/i]
  for (const pattern of preferences) {
    const match = chat.filter((m) => pattern.test(m)).sort().reverse()[0]
    if (match) return match
  }
  return chat[0] ?? models[0]
}

/** Smallest/fastest chat model for titles and summaries. */
export function pickMiniModel(models: string[]): string | undefined {
  const chat = models.filter((m) => !isNonChatModel(m))
  const preferences = [/claude.*haiku/i, /gpt-.*mini/i, /gemini.*flash/i, /deepseek-(chat|flash)/i, /claude.*sonnet/i]
  for (const pattern of preferences) {
    const match = chat.filter((m) => pattern.test(m)).sort().reverse()[0]
    if (match) return match
  }
  return pickDefaultModel(models)
}

/** Models whose names suggest image input support (vision). */
export function guessSupportsImages(id: string): boolean {
  return /(claude|gpt-4o|gpt-4\.1|gpt-5|gemini|qwen.*vl|glm-4v|vision|o3|o4)/i.test(id) && !isNonChatModel(id)
}
