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

  test('reuses the existing group key without creating a token', async () => {
    const { client, calls } = fakeRelay({
      'GET /api/token/': () => ({ body: { success: true, data: { items: [{ id: 9, name: clientTokenName('vip'), group: 'vip', status: 1 }], total: 1 } } }),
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
    expect(create.body).toMatchObject({ name: 'MoLink Workbench · default', group: 'default', expired_time: -1, unlimited_quota: true })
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
