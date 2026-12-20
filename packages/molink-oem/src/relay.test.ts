import { describe, expect, test } from 'bun:test'
import { MolinkRelayClient, MolinkRelayError, clientTokenName, isNonChatModel, pickDefaultModel, pickMiniModel, type FetchLike } from './relay.ts'

interface Call { method: string; url: string; auth: string | null; body: unknown }

function fakeRelay(routes: Record<string, (call: Call) => { status?: number; body: unknown }>) {
  const calls: Call[] = []
  const fetchImpl: FetchLike = async (input, init) => {
    const url = new URL(input)
    const method = init?.method ?? 'GET'
    const headers = new Headers(init?.headers)
    const call: Call = { method, url: url.pathname + url.search, auth: headers.get('authorization'), body: init?.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    const handler = routes[`${method} ${url.pathname}`]
    if (!handler) return new Response(JSON.stringify({ success: false, message: 'no route' }), { status: 404 })
    const result = handler(call)
    return new Response(JSON.stringify(result.body), { status: result.status ?? 200 })
  }
  return { calls, client: new MolinkRelayClient('nap_test', { origin: 'https://relay.test', fetch: fetchImpl }) }
}

describe('MolinkRelayClient', () => {
  test('reads check-in status and submits once with the account and optional challenge header', async () => {
    const requests: Request[] = []
    const client = new MolinkRelayClient('nap_test', { fetch: async (url, init) => {
      const req = new Request(url, init)
      requests.push(req)
      const checked = req.method === 'POST'
      return Response.json({ success: true, data: {
        account_id: 7, available: true, turnstile: true, checked_in_today: checked,
        total_quota: checked ? 80_000 : 0, quota_per_unit: 500_000,
      } })
    } })
    expect(await client.checkin('status', 7)).toEqual({ state: 'available', turnstile: true })
    expect(await client.checkin('claim', 7, 'proof')).toEqual({ state: 'checked', rewardUsd: 0.16 })
    expect(requests.map(r => r.method)).toEqual(['GET', 'POST'])
    const post = requests[1]!
    expect(post.url).toBe('https://getmolinkapi.com/api/user/oem/workbench/checkin')
    expect(post.headers.get('authorization')).toBe('Bearer nap_test')
    expect(post.headers.get('X-MoLink-Turnstile')).toBe('proof')
    expect(await post.json()).toEqual({ account_id: 7 })
    expect((await client.checkin('status', 2)).state).toBe('error')
  })

  test('reconciles a duplicate with one read and never retries a claim', async () => {
    const { client, calls } = fakeRelay({
      'POST /api/user/oem/workbench/checkin': () => ({ status: 409, body: { success: false } }),
      'GET /api/user/oem/workbench/checkin': () => ({ body: { success: true, data: {
        account_id: 7, checked_in_today: true, total_quota: 250_000, quota_per_unit: 500_000,
      } } }),
    })
    expect(await client.checkin('claim', 7)).toEqual({ state: 'checked', rewardUsd: 0.5 })
    expect(calls.map(c => c.method)).toEqual(['POST', 'GET'])
  })

  test('old grants need consent and old servers hide the action', async () => {
    for (const [status, state] of [[403, 'authorize'], [404, 'disabled'], [429, 'limited']] as const) {
      const { client } = fakeRelay({
        'GET /api/user/oem/workbench/checkin': () => ({ status, body: { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED' } }),
      })
      expect((await client.checkin('status', 7)).state).toBe(state)
    }
  })

  test('uses the public OEM check-in flag only, without sending credentials', async () => {
    for (const active of [true, false, 'true', undefined]) {
      const { client, calls } = fakeRelay({
        'GET /api/status': () => ({ body: { success: true, data: {
          quota_per_unit: 250_000, checkin_enabled: true, oem_monthly_checkin_active: active,
        } } }),
      })
      expect(await client.getSiteSettings()).toEqual({ quotaPerUnit: 250_000, checkinActive: active === true })
      expect(calls).toEqual([{ method: 'GET', url: '/api/status', auth: null, body: undefined }])
    }
  })

  test('lists groups with default first and auto last', async () => {
    const { client, calls } = fakeRelay({
      'GET /api/user/self/groups': () => ({ body: { success: true, data: { vip: { ratio: 2, desc: 'VIP' }, auto: { ratio: 'auto', desc: '' }, default: { ratio: 1, desc: '默认' } } } }),
    })
    expect((await client.listGroups()).map((g) => g.name)).toEqual(['default', 'vip', 'auto'])
    expect(calls[0]!.auth).toBe('Bearer nap_test')
  })

  test('converts quota to USD with the site quota unit', async () => {
    const { client } = fakeRelay({
      'GET /api/user/self': () => ({ body: { success: true, data: { id: 3, username: 'u', quota: 1_250_000, used_quota: 10, group: 'default' } } }),
      'GET /api/status': () => ({ body: { success: true, data: { quota_per_unit: 500_000 } } }),
    })
    expect((await client.getAccount()).balanceUsd).toBe(2.5)
  })

  test.each([clientTokenName('vip'), 'MoLink Workbench · vip'])('reuses %s without creating a token', async (keyName) => {
    const { client, calls } = fakeRelay({
      'GET /api/token/': () => ({ body: { success: true, data: { items: [{ id: 9, name: keyName, group: 'vip', status: 1 }], total: 1 } } }),
      'POST /api/token/9/key': () => ({ body: { success: true, data: { key: 'abc' } } }),
    })
    expect(await client.ensureGroupKey('vip')).toEqual({ tokenId: 9, key: 'sk-abc', created: false })
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/token/')).toBe(false)
  })

  test('creates an unlimited, non-expiring token for a new group', async () => {
    let created = false
    const { client, calls } = fakeRelay({
      'GET /api/token/': () => ({ body: { success: true, data: { items: created ? [{ id: 12, name: clientTokenName('default'), group: 'default', status: 1 }] : [{ id: 4, name: 'mine', group: 'default', status: 1 }], total: 1 } } }),
      'POST /api/token/': () => { created = true; return { body: { success: true } } },
      'POST /api/token/12/key': () => ({ body: { success: true, data: { key: 'sk-new' } } }),
    })
    expect(await client.ensureGroupKey('default')).toEqual({ tokenId: 12, key: 'sk-new', created: true })
    const create = calls.find((c) => c.method === 'POST' && c.url === '/api/token/')!
    expect(create.body).toMatchObject({ name: 'MoLink Agent · default', group: 'default', expired_time: -1, unlimited_quota: true })
  })

  test('surfaces 401 as an auth error', async () => {
    const { client } = fakeRelay({
      'GET /api/user/self/groups': () => ({ status: 401, body: { success: false, code: 'ACCESS_TOKEN_EXPIRED', message: 'expired' } }),
    })
    const error = await client.listGroups().catch((e) => e)
    expect(error).toBeInstanceOf(MolinkRelayError)
    expect(error.isAuthError).toBe(true)
  })

  test('lists models with the group key, chat models before image models', async () => {
    const { client, calls } = fakeRelay({
      'GET /v1/models': () => ({ body: { data: [{ id: 'gpt-image-2' }, { id: 'claude-sonnet-4-5' }, { id: 'claude-sonnet-4-5' }, { id: 'deepseek-chat' }] } }),
    })
    expect(await client.listModels('sk-group')).toEqual(['claude-sonnet-4-5', 'deepseek-chat', 'gpt-image-2'])
    expect(calls[0]!.auth).toBe('Bearer sk-group')
  })
})

describe('model picking', () => {
  const models = ['claude-haiku-4-5', 'claude-opus-4-1', 'claude-sonnet-4-5', 'gpt-image-2', 'text-embedding-3-small']
  test('default prefers a strong chat model and skips non-chat models', () => {
    expect(pickDefaultModel(models)).toBe('claude-opus-4-1')
    expect(pickDefaultModel(['gpt-image-2', 'qwen-max'])).toBe('qwen-max')
    expect(isNonChatModel('text-embedding-3-small')).toBe(true)
  })
  test('mini prefers a small model', () => {
    expect(pickMiniModel(models)).toBe('claude-haiku-4-5')
  })
})
