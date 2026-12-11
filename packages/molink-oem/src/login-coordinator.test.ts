import { describe, expect, test } from 'bun:test'
import { LoginCoordinator } from './login-coordinator.ts'
import type { LoginGrant, LoginSession } from './login.ts'

function fakeSession() {
  let resolve!: (g: LoginGrant) => void
  let reject!: (e: Error) => void
  const result = new Promise<LoginGrant>((res, rej) => { resolve = res; reject = rej })
  result.catch(() => {})
  const session: LoginSession = { authorizeUrl: 'https://relay.test/oem/client-authorize', port: 1, result, cancel: () => reject(new Error('登录已取消')) }
  return { session, resolve, reject }
}

const grant = { accessToken: 'nap_' + 'a'.repeat(43), expiresAt: 0 }

describe('LoginCoordinator', () => {
  test('start returns before the user signs in; wait long-polls until the grant is signed in', async () => {
    const fake = fakeSession()
    const opened: string[] = []
    const login = new LoginCoordinator({
      startSession: async () => fake.session,
      openBrowser: async (url) => { opened.push(url) },
      signIn: async (g) => `signed:${g.accessToken.slice(0, 4)}`,
    })
    await login.start()
    expect(opened).toEqual([fake.session.authorizeUrl])
    expect(await login.wait(10)).toEqual({ done: false })
    expect(await login.wait(10)).toEqual({ done: false })
    fake.resolve(grant)
    expect(await login.wait(1000)).toEqual({ done: true, status: 'signed:nap_' })
    await expect(login.wait(10)).rejects.toThrow('登录已取消')
  })

  test('a slow sign-in after the grant keeps polling instead of failing', async () => {
    const fake = fakeSession()
    let finish!: (s: string) => void
    const login = new LoginCoordinator({
      startSession: async () => fake.session,
      openBrowser: async () => {},
      signIn: () => new Promise<string>((res) => { finish = res }),
    })
    await login.start()
    fake.resolve(grant)
    expect(await login.wait(20)).toEqual({ done: false })
    finish('ok')
    expect(await login.wait(1000)).toEqual({ done: true, status: 'ok' })
  })

  test('cancel rejects a waiting poll and closes the loopback session', async () => {
    const fake = fakeSession()
    let cancelled = false
    fake.session.cancel = () => { cancelled = true; fake.reject(new Error('登录已取消')) }
    const login = new LoginCoordinator({ startSession: async () => fake.session, openBrowser: async () => {}, signIn: async () => 'x' })
    await login.start()
    const waiting = login.wait(5000)
    login.cancel()
    await expect(waiting).rejects.toThrow('登录已取消')
    expect(cancelled).toBe(true)
  })

  test('login errors surface through wait', async () => {
    const fake = fakeSession()
    const login = new LoginCoordinator({ startSession: async () => fake.session, openBrowser: async () => {}, signIn: async () => { throw new Error('这个访问令牌无效') } })
    await login.start()
    fake.resolve(grant)
    await expect(login.wait(1000)).rejects.toThrow('访问令牌无效')
  })

  test('a browser that cannot open does not fail the login', async () => {
    const fake = fakeSession()
    const login = new LoginCoordinator({ startSession: async () => fake.session, openBrowser: async () => { throw new Error('no browser') }, signIn: async () => 'ok' })
    await login.start()
    fake.resolve(grant)
    expect(await login.wait(1000)).toEqual({ done: true, status: 'ok' })
  })

  test('pasted token signs in in the background and can be cancelled', async () => {
    let finish!: (s: string) => void
    const login = new LoginCoordinator<string>({ startSession: async () => fakeSession().session, openBrowser: async () => {}, signIn: () => new Promise((res) => { finish = res }) })
    login.startWithToken(grant.accessToken)
    expect(await login.wait(10)).toEqual({ done: false })
    finish('ok')
    expect(await login.wait(1000)).toEqual({ done: true, status: 'ok' })

    login.startWithToken(grant.accessToken)
    const waiting = login.wait(5000)
    login.cancel()
    await expect(waiting).rejects.toThrow('登录已取消')
  })

  test('starting again cancels the previous login', async () => {
    const first = fakeSession()
    const second = fakeSession()
    const sessions = [first.session, second.session]
    const login = new LoginCoordinator({ startSession: async () => sessions.shift()!, openBrowser: async () => {}, signIn: async (g) => g.accessToken })
    await login.start()
    const stale = login.wait(5000)
    await login.start()
    await expect(stale).rejects.toThrow('登录已取消')
    second.resolve(grant)
    expect(await login.wait(1000)).toEqual({ done: true, status: grant.accessToken })
  })
})
