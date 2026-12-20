/**
 * MoLink account service (server side). Owns the access token, turns MoLink
 * groups into Craft LLM connections and keeps their model lists in sync.
 *
 * Craft binds one API key per connection and locks a session to its
 * connection, so every MoLink group becomes one connection `molink-<group>`
 * (pi_compat + openai-completions on https://getmolinkapi.com/v1) whose key is
 * the client's hidden per-group token. The composer's switcher then shows
 * group → model.
 *
 * Craft dependencies are injected (`MolinkHost`) so this file stays free of
 * Craft imports and is unit-testable.
 */
import { supportsMolinkReasoning } from './reasoning.ts'
import { MOLINK_API_BASE_URL, MOLINK_ORIGIN } from './brand.ts'
import {
  MolinkRelayClient,
  MolinkRelayError,
  guessSupportsImages,
  isNonChatModel,
  pickDefaultModel,
  pickMiniModel,
  type FetchLike,
  type CheckinResult,
  type MolinkAccount,
  type MolinkGroup,
} from './relay.ts'

export const CONNECTION_SLUG_PREFIX = 'molink-'
/** Vault slot for the dashboard access token (stored like an LLM key under this pseudo-slug). */
export const ACCESS_TOKEN_SLOT = 'molink-account'

export interface MolinkConnectionSpec {
  slug: string
  name: string
  group: string
  baseUrl: string
  models: Array<{ id: string; name: string; shortName: string; description: string; provider: 'pi'; contextWindow: number; supportsImages?: boolean; supportsThinking?: boolean }>
  defaultModel?: string
}

/** What the service needs from Craft. Implemented in server-core (`molink` RPC module). */
export interface MolinkHost {
  getSecret(slot: string): Promise<string | null>
  setSecret(slot: string, value: string): Promise<void>
  deleteSecret(slot: string): Promise<void>
  listConnectionSlugs(): string[]
  /** Creates or updates a connection; the key is written to the connection's vault slot. */
  upsertConnection(spec: MolinkConnectionSpec, apiKey: string): Promise<void>
  /** Updates only the model list of an existing connection. */
  setConnectionModels(slug: string, models: MolinkConnectionSpec['models'], defaultModel?: string): Promise<void>
  deleteConnection(slug: string): Promise<void>
  setDefaultConnection(slug: string): void
  getDefaultConnection(): string | null
  /** Remembers the account in non-secret config for display. */
  saveProfile(profile: MolinkProfile | null): void
  loadProfile(): MolinkProfile | null
  notifyChanged(): void
}

export interface MolinkProfile {
  username: string
  displayName: string
  expiresAt: number
}

export interface MolinkStatus {
  signedIn: boolean
  /** Site-wide availability only. The website owns the user's check-in history. */
  checkinActive?: boolean
  profile: MolinkProfile | null
  /** null when the account could not be read (offline, revoked). */
  account: MolinkAccount | null
  groups: Array<MolinkGroup & { connected: boolean; slug: string }>
  error?: string
  /** The access token was rejected; the UI should offer to sign in again. */
  needsSignIn?: boolean
}

export function connectionSlugForGroup(group: string): string {
  const safe = group.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'group'
  // Names that are not already slug-safe (e.g. Chinese) get a stable hash so they never collide.
  const suffix = safe === group ? '' : `-${stableHash(group)}`
  const slug = `${CONNECTION_SLUG_PREFIX}${safe}${suffix}`
  return slug === ACCESS_TOKEN_SLOT ? `${slug}-group` : slug
}

function stableHash(text: string): string {
  let hash = 2166136261
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619) >>> 0
  return hash.toString(36).slice(0, 6)
}

export function isMolinkConnectionSlug(slug: string): boolean {
  return slug.startsWith(CONNECTION_SLUG_PREFIX) && slug !== ACCESS_TOKEN_SLOT
}

export function toModelDefinitions(ids: string[]): MolinkConnectionSpec['models'] {
  return ids
    .filter((id) => !isNonChatModel(id))
    .map((id) => ({
      id,
      name: id,
      shortName: id,
      description: '',
      provider: 'pi' as const,
      contextWindow: /claude|gemini|gpt-4\.1|gpt-5/i.test(id) ? 200_000 : 131_072,
      supportsImages: guessSupportsImages(id),
      supportsThinking: supportsMolinkReasoning(id),
    }))
}

/**
 * Picks a default and a small model that actually answer, checking at most `maxProbes` candidates
 * in preference order. Models that failed the probe are left out of `ordered` (the list the picker
 * and Craft's small-model choice read); the next refresh re-probes, so they return once a channel
 * is back.
 */
export async function chooseLiveModels(
  ids: string[],
  probe: (model: string) => Promise<boolean>,
  maxProbes = 6,
  /** Total probing time; past it the remaining models are assumed usable. Keeps
   * connecting a group well under the app's 30 s RPC timeout on slow links. */
  budgetMs = 12_000,
  now: () => number = Date.now,
): Promise<{ ordered: string[]; defaultModel?: string; miniModel?: string; dead: string[] }> {
  const dead: string[] = []
  const alive = new Map<string, boolean>()
  let probes = 0
  const deadline = now() + budgetMs
  const check = async (id: string) => {
    if (!alive.has(id)) {
      // Out of budget (count or time): assume usable.
      if (probes >= maxProbes || now() >= deadline) return true
      probes++
      const remaining = Math.max(0, deadline - now())
      let timer: ReturnType<typeof setTimeout> | undefined
      // A probe that outlives the budget counts as usable: slow is not down.
      const timedOut = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(true), remaining) })
      alive.set(id, await Promise.race([probe(id), timedOut]).finally(() => clearTimeout(timer)))
      if (!alive.get(id)) dead.push(id)
    }
    return alive.get(id)!
  }
  const pickLive = async (pick: (ids: string[]) => string | undefined) => {
    let pool = ids.filter((id) => !dead.includes(id))
    while (pool.length > 0) {
      const candidate = pick(pool)
      if (!candidate) return undefined
      if (await check(candidate)) return candidate
      pool = pool.filter((id) => id !== candidate)
    }
    return undefined
  }
  const defaultModel = await pickLive(pickDefaultModel)
  const miniModel = await pickLive(pickMiniModel)
  const ordered = ids.filter((id) => !dead.includes(id))
  return { ordered, defaultModel, miniModel, dead }
}

export class MolinkAccountService {
  private site?: { quotaPerUnit: number; checkinActive: boolean; refreshAt: number }

  constructor(
    private readonly host: MolinkHost,
    private readonly options: { origin?: string; fetch?: FetchLike } = {},
  ) {}

  private async client(): Promise<MolinkRelayClient | null> {
    const token = await this.host.getSecret(ACCESS_TOKEN_SLOT)
    return token ? new MolinkRelayClient(token, this.options) : null
  }

  private baseUrl(): string {
    return this.options.origin ? `${this.options.origin.replace(/\/+$/, '')}/v1` : MOLINK_API_BASE_URL
  }

  /** Stores a token from the browser login or the paste fallback, after checking it works. */
  async signIn(accessToken: string, expiresAt = 0): Promise<MolinkStatus> {
    const token = accessToken.trim()
    if (!/^nap_[A-Za-z0-9]{20,}$/.test(token)) {
      throw new Error('访问令牌格式不对：应以 nap_ 开头。请在 MoLink「安全设置 → 访问令牌」中创建，并勾选 个人资料读取、API 密钥读取/写入/查看 权限。')
    }
    const client = new MolinkRelayClient(token, this.options)
    let account: MolinkAccount
    let groups: MolinkGroup[]
    try {
      ;[account, groups] = await Promise.all([client.getAccount(), client.listGroups()])
    } catch (error) {
      if (error instanceof MolinkRelayError && (error.isAuthError || error.status === 403)) {
        throw new Error('这个访问令牌无效、已过期或权限不足，请重新登录或重新创建令牌。')
      }
      throw error
    }
    await this.host.setSecret(ACCESS_TOKEN_SLOT, token)
    this.host.saveProfile({ username: account.username, displayName: account.displayName, expiresAt })
    // Connect the user's own group (or the first one) right away so chat works immediately.
    const first = groups.find((g) => g.name === account.group) ?? groups.find((g) => g.name === 'default') ?? groups[0]
    if (first) await this.connectGroup(first.name, true)
    this.host.notifyChanged()
    return this.status()
  }

  async signOut(): Promise<void> {
    for (const slug of this.host.listConnectionSlugs().filter(isMolinkConnectionSlug)) {
      await this.host.deleteConnection(slug)
    }
    await this.host.deleteSecret(ACCESS_TOKEN_SLOT)
    this.host.saveProfile(null)
    this.host.notifyChanged()
  }

  async checkin(action: unknown, accountId: unknown, challenge?: unknown): Promise<CheckinResult> {
    if ((action !== 'status' && action !== 'claim') || typeof accountId !== 'number' ||
      !Number.isSafeInteger(accountId) || accountId < 1 ||
      (challenge !== undefined && (action !== 'claim' || typeof challenge !== 'string' ||
        !/^[!-~]{1,2048}$/.test(challenge)))) return { state: 'error' }
    const client = await this.client()
    return client ? client.checkin(action, accountId, challenge) : { state: 'authorize' }
  }

  async status(): Promise<MolinkStatus> {
    const profile = this.host.loadProfile()
    const client = await this.client()
    if (!client) return { signedIn: false, profile: null, account: null, groups: [] }
    const connected = new Set(this.host.listConnectionSlugs())
    try {
      // Reuse the public quota lookup. Re-read the feature flag in long-running tray sessions.
      if (!this.site || Date.now() >= this.site.refreshAt) {
        try {
          this.site = { ...await client.getSiteSettings(), refreshAt: Date.now() + 5 * 60_000 }
        } catch (error) {
          if (!this.site) throw error
          this.site = { ...this.site, checkinActive: false, refreshAt: Date.now() + 60_000 }
        }
      }
      const [account, groups] = await Promise.all([client.getAccount(this.site.quotaPerUnit), client.listGroups()])
      return {
        signedIn: true,
        checkinActive: this.site.checkinActive,
        profile,
        account,
        groups: groups.map((g) => ({ ...g, slug: connectionSlugForGroup(g.name), connected: connected.has(connectionSlugForGroup(g.name)) })),
      }
    } catch (error) {
      const needsSignIn = error instanceof MolinkRelayError && error.isAuthError
      return {
        signedIn: true,
        profile,
        account: null,
        groups: [],
        needsSignIn,
        error: needsSignIn ? '登录已失效，请重新登录 MoLink。' : `无法连接 MoLink：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  /**
   * Makes `group` usable: creates or reuses the hidden per-group key, then
   * fetches that key's model list into the group's connection.
   */
  async connectGroup(group: string, makeDefault = false): Promise<MolinkConnectionSpec> {
    const client = await this.client()
    if (!client) throw new Error('请先登录 MoLink')
    const { key } = await client.ensureGroupKey(group)
    const live = await chooseLiveModels(toModelDefinitions(await client.listModels(key)).map((m) => m.id), (m) => client.probeChatModel(key, m))
    const models = toModelDefinitions(live.ordered)
    const groups = await client.listGroups().catch(() => [] as MolinkGroup[])
    const info = groups.find((g) => g.name === group)
    const spec: MolinkConnectionSpec = {
      slug: connectionSlugForGroup(group),
      name: info && info.description && info.description !== group ? `${group} · ${info.description}` : group,
      group,
      baseUrl: this.baseUrl(),
      models,
      defaultModel: live.defaultModel ?? pickDefaultModel(live.ordered),
    }
    await this.host.upsertConnection(spec, key)
    const current = this.host.getDefaultConnection()
    if (makeDefault || !current || !isMolinkConnectionSlug(current)) this.host.setDefaultConnection(spec.slug)
    this.host.notifyChanged()
    return spec
  }

  /** Re-reads the model list of an already connected group (menu open, refresh button). */
  async refreshGroupModels(slug: string): Promise<string[]> {
    if (!isMolinkConnectionSlug(slug)) return []
    const key = await this.host.getSecret(slug)
    const client = await this.client()
    if (!key || !client) return []
    const live = await chooseLiveModels(toModelDefinitions(await client.listModels(key)).map((m) => m.id), (m) => client.probeChatModel(key, m))
    const models = toModelDefinitions(live.ordered)
    await this.host.setConnectionModels(slug, models, live.defaultModel ?? pickDefaultModel(live.ordered))
    this.host.notifyChanged()
    return models.map((m) => m.id)
  }

  /** Image-capable models of a group, for the image tool. */
  async listImageModels(slug: string): Promise<string[]> {
    const key = await this.host.getSecret(slug)
    const client = await this.client()
    if (!key || !client) return []
    return (await client.listModels(key)).filter((id) => /image|banana|imagen|dall-e|seedream|flux/i.test(id))
  }
}

export { MOLINK_ORIGIN }
