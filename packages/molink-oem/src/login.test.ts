import { describe, expect, test } from 'bun:test'
import { startBrowserLogin } from './login.ts'

const token = 'nap_' + 'a'.repeat(43)

async function post(port: number, fields: Record<string, string>, path = '/molink/callback') {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  })
}

describe('startBrowserLogin', () => {
  test('builds the authorize URL for the loopback port and resolves on the matching state', async () => {
    const session = await startBrowserLogin({ origin: 'https://relay.test' })
    const url = new URL(session.authorizeUrl)
    expect(url.origin + url.pathname).toBe('https://relay.test/oem/client-authorize')
    expect(url.searchParams.get('client')).toBe('craft')
    expect(Number(url.searchParams.get('port'))).toBe(session.port)
    expect(session.port).toBeGreaterThanOrEqual(1024)
    const state = url.searchParams.get('state')!
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/)

    const wrong = await post(session.port, { token, state: 'x'.repeat(43) })
    expect(wrong.status).toBe(400)
    const ok = await post(session.port, { token, state, expires_at: '1900000000' })
    expect(ok.status).toBe(200)
    expect(await session.result).toEqual({ accessToken: token, expiresAt: 1900000000 })
  })

  test('rejects GET callbacks so a token never travels in a URL', async () => {
    const session = await startBrowserLogin()
    const response = await fetch(`http://127.0.0.1:${session.port}/molink/callback?token=${token}`)
    expect(response.status).toBe(405)
    session.cancel()
    await expect(session.result).rejects.toThrow('登录已取消')
  })

  test('times out', async () => {
    const session = await startBrowserLogin({ timeoutMs: 30 })
    await expect(session.result).rejects.toThrow('登录超时')
  })
})
