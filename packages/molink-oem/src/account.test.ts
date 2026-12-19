import { describe, expect, test, setSystemTime } from 'bun:test'
import { ACCESS_TOKEN_SLOT, MolinkAccountService, chooseLiveModels, connectionSlugForGroup, type MolinkConnectionSpec, type MolinkHost, type MolinkProfile } from './account.ts'
import { clientTokenName, type FetchLike } from './relay.ts'

const TOKEN = 'nap_' + 'b'.repeat(43)

function fakeHost() {
  const secrets = new Map<string, string>()
  const connections = new Map<string, MolinkConnectionSpec>()
  let profile: MolinkProfile | null = null
  let defaultSlug: string | null = 'anthropic-api'
  const host: MolinkHost = {
    getSecret: async (slot) => secrets.get(slot) ?? null,
    setSecret: async (slot, value) => void secrets.set(slot, value),
    deleteSecret: async (slot) => void secrets.delete(slot),
    listConnectionSlugs: () => [...connections.keys()],
    upsertConnection: async (spec, key) => {
      connections.set(spec.slug, spec)
      secrets.set(spec.slug, key)
    },
    setConnectionModels: async (slug, models, defaultModel) => {
      connections.set(slug, { ...connections.get(slug)!, models, defaultModel })
    },
    deleteConnection: async (slug) => {
      connections.delete(slug)
      secrets.delete(slug)
    },
    setDefaultConnection: (slug) => void (defaultSlug = slug),
    getDefaultConnection: () => defaultSlug,
    saveProfile: (p) => void (profile = p),
    loadProfile: () => profile,
    notifyChanged: () => {},
  }
  return { host, secrets, connections, getDefault: () => defaultSlug }
}

function fakeRelay() {
  const tokens: Array<{ id: number; name: string; group: string; status: number }> = []
  const models: Record<string, string[]> = { 'sk-1': ['claude-sonnet-4-5', 'gpt-image-2'], 'sk-2': ['deepseek-chat'] }
  const fetchImpl: FetchLike = async (input, init) => {
    const url = new URL(input)
    const auth = new Headers(init?.headers).get('authorization') ?? ''
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    const route = `${init?.method ?? 'GET'} ${url.pathname}`
    if (url.pathname.startsWith('/api/') && url.pathname !== '/api/status' && auth !== `Bearer ${TOKEN}`) {
      return json({ success: false, message: 'invalid access token' }, 401)
    }
    switch (route) {
      case 'GET /api/status': return json({ success: true, data: { quota_per_unit: 500000 } })
      case 'GET /api/user/self': return json({ success: true, data: { id: 1, username: 'alice', quota: 5_000_000, group: 'vip' } })
      case 'GET /api/user/self/groups': return json({ success: true, data: { default: { ratio: 1, desc: '默认分组' }, vip: { ratio: 0.8, desc: 'VIP' } } })
      case 'GET /api/token/': return json({ success: true, data: { items: tokens, total: tokens.length } })
      case 'POST /api/token/': {
        const body = JSON.parse(String(init!.body))
        tokens.push({ id: tokens.length + 1, name: body.name, group: body.group, status: 1 })
        return json({ success: true })
      }
      case 'GET /v1/models': return json({ data: (models[auth.slice(7)] ?? []).map((id) => ({ id })) })
      case 'POST /v1/chat/completions': return json({ choices: [{ message: { content: 'ok' } }] })
    }
    const reveal = url.pathname.match(/^\/api\/token\/(\d+)\/key$/)
    if (reveal) return json({ success: true, data: { key: String(reveal[1]) } })
    return json({ success: false }, 404)
  }
  return { fetchImpl, tokens }
}

describe('MolinkAccountService', () => {
  test('rejects malformed check-in RPC inputs and never submits without a credential', async () => {
    const { host, secrets } = fakeHost()
    let requests = 0
    const service = new MolinkAccountService(host, { fetch: async () => { requests++; throw new Error('unexpected request') } })
    expect((await service.checkin('claim', 7)).state).toBe('authorize')
    secrets.set(ACCESS_TOKEN_SLOT, TOKEN)
    expect((await service.checkin('invalid', 7)).state).toBe('error')
    expect((await service.checkin('claim', 0)).state).toBe('error')
    expect((await service.checkin('claim', 7, 'x'.repeat(2049))).state).toBe('error')
    expect(requests).toBe(0)
  })

  test('refreshes the check-in flag without polling it on every balance read', async () => {
    const { host, secrets } = fakeHost()
    const relay = fakeRelay()
    let active = true
    let requests = 0
    const service = new MolinkAccountService(host, { fetch: async (url, init) => {
      if (new URL(url).pathname !== '/api/status') return relay.fetchImpl(url, init)
      requests++
      return Response.json({ success: true, data: { quota_per_unit: 250_000, oem_monthly_checkin_active: active } })
    } })
    expect((await service.status()).checkinActive).toBeUndefined()
    expect(requests).toBe(0)
    secrets.set(ACCESS_TOKEN_SLOT, TOKEN)
    try {
      expect((await service.status()).checkinActive).toBe(true)
      expect((await service.status()).account?.balanceUsd).toBe(20)
      expect(requests).toBe(1)
      active = false
      setSystemTime(Date.now() + 5 * 60_000)
      expect((await service.status()).checkinActive).toBe(false)
      expect(requests).toBe(2)
    } finally {
      setSystemTime()
    }
  })

  test('sign-in stores the token, connects the user group and makes it default', async () => {
    const { host, secrets, connections, getDefault } = fakeHost()
    const relay = fakeRelay()
    const service = new MolinkAccountService(host, { origin: 'https://relay.test', fetch: relay.fetchImpl })
    const status = await service.signIn(TOKEN, 123)

    expect(secrets.get(ACCESS_TOKEN_SLOT)).toBe(TOKEN)
    expect(status.account?.balanceUsd).toBe(10)
    const vip = connections.get('molink-vip')!
    expect(vip.baseUrl).toBe('https://relay.test/v1')
    expect(vip.models.map((m) => m.id)).toEqual(['claude-sonnet-4-5'])
    expect(vip.defaultModel).toBe('claude-sonnet-4-5')
    expect(secrets.get('molink-vip')).toBe('sk-1')
    expect(getDefault()).toBe('molink-vip')
    expect(relay.tokens[0]!.name).toBe(clientTokenName('vip'))
    expect(status.groups.find((g) => g.name === 'vip')?.connected).toBe(true)
    expect(status.groups.find((g) => g.name === 'default')?.connected).toBe(false)
  })

  test('connecting a second group gives it its own key and models', async () => {
    const { host, secrets, connections } = fakeHost()
    const relay = fakeRelay()
    const service = new MolinkAccountService(host, { origin: 'https://relay.test', fetch: relay.fetchImpl })
    await service.signIn(TOKEN)
    await service.connectGroup('default')
    expect(secrets.get('molink-default')).toBe('sk-2')
    expect(connections.get('molink-default')!.models.map((m) => m.id)).toEqual(['deepseek-chat'])
    await service.connectGroup('default')
    expect(relay.tokens).toHaveLength(2)
  })

  test('rejects a malformed or unauthorized token without storing it', async () => {
    const { host, secrets } = fakeHost()
    const service = new MolinkAccountService(host, { origin: 'https://relay.test', fetch: fakeRelay().fetchImpl })
    await expect(service.signIn('sk-not-a-pat')).rejects.toThrow('nap_')
    await expect(service.signIn('nap_' + 'z'.repeat(43))).rejects.toThrow('无效')
    expect(secrets.size).toBe(0)
  })

  test('sign-out removes every MoLink connection and the token', async () => {
    const { host, secrets, connections } = fakeHost()
    const service = new MolinkAccountService(host, { origin: 'https://relay.test', fetch: fakeRelay().fetchImpl })
    await service.signIn(TOKEN)
    await service.signOut()
    expect(connections.size).toBe(0)
    expect(secrets.size).toBe(0)
    expect((await service.status()).signedIn).toBe(false)
  })

  test('a revoked token reports needsSignIn', async () => {
    const { host, secrets } = fakeHost()
    secrets.set(ACCESS_TOKEN_SLOT, 'nap_' + 'r'.repeat(43))
    const service = new MolinkAccountService(host, { origin: 'https://relay.test', fetch: fakeRelay().fetchImpl })
    const status = await service.status()
    expect(status.needsSignIn).toBe(true)
  })

  test('group slugs are URL-safe and never collide with the token slot', () => {
    expect(connectionSlugForGroup('vip')).toBe('molink-vip')
    expect(connectionSlugForGroup('VIP 组')).toMatch(/^molink-vip-[a-z0-9]+$/)
    expect(connectionSlugForGroup('默认')).not.toBe(connectionSlugForGroup('高级'))
    expect(connectionSlugForGroup('account')).toBe('molink-account-group')
  })
})

describe('chooseLiveModels', () => {
  // Mirrors the live MoLink default group on 2026-12-10: Haiku is listed but has no channel (503).
  const ids = ['claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5', 'deepseek-flash', 'gpt-6.2-sol']
  const down = new Set(['claude-haiku-5-5'])

  test('skips a listed model with no live channel for the small model', async () => {
    const probed: string[] = []
    const live = await chooseLiveModels(ids, async (m) => (probed.push(m), !down.has(m)))
    expect(live.defaultModel).toBe('claude-opus-5-5')
    expect(live.miniModel).toBe('deepseek-flash')
    expect(live.dead).toEqual(['claude-haiku-5-5'])
    expect(live.ordered).not.toContain('claude-haiku-5-5')
    expect(probed).toEqual(['claude-opus-5-5', 'claude-haiku-5-5', 'deepseek-flash'])
  })

  test('falls back to the next default when the preferred one is down', async () => {
    const live = await chooseLiveModels(ids, async (m) => m !== 'claude-opus-5-5')
    expect(live.defaultModel).toBe('claude-sonnet-5-5')
  })

  test('a slow relay never holds up connecting past the time budget', async () => {
    const started = Date.now()
    const live = await chooseLiveModels(ids, () => new Promise<boolean>(() => {}), 6, 50)
    expect(Date.now() - started).toBeLessThan(1000)
    expect(live.defaultModel).toBe('claude-opus-5-5')
    expect(live.dead).toEqual([])
  })

  test('stops probing after the budget and assumes the rest work', async () => {
    let calls = 0
    const live = await chooseLiveModels(ids, async () => (calls++, false), 2)
    expect(calls).toBe(2)
    expect(live.defaultModel).toBeDefined()
  })
})
