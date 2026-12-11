/**
 * Browser login as short RPC calls.
 *
 * The app's RPC client times out every request after 30 s, but a browser login
 * takes as long as the user needs to sign in on the website (up to the login
 * session's 10 minutes). So `start` returns as soon as the browser is open and
 * `wait` long-polls in windows shorter than the RPC timeout until the grant
 * arrives, the user cancels, or the session times out.
 *
 * The sign-in that follows the grant (account, groups, first group key and
 * model probes) runs in the background too, so it can never hit the timeout.
 */
import type { LoginGrant, LoginSession } from './login.ts'

export type LoginWaitResult<T> = { done: false } | { done: true; status: T }

export interface LoginCoordinatorDeps<T> {
  startSession: () => Promise<LoginSession>
  openBrowser: (url: string) => Promise<void>
  signIn: (grant: LoginGrant) => Promise<T>
}

interface ActiveLogin<T> {
  session: LoginSession | null
  outcome: Promise<T>
  /** Rejects a pending `wait` when the login is cancelled or replaced. */
  abort: (error: Error) => void
}

function abortable<T>(work: Promise<T>): { outcome: Promise<T>; abort: (error: Error) => void } {
  let abort: (error: Error) => void = () => {}
  const aborted = new Promise<never>((_, reject) => {
    abort = reject
  })
  const outcome = Promise.race([work, aborted])
  outcome.catch(() => {})
  work.catch(() => {})
  return { outcome, abort }
}

export class LoginCoordinator<T> {
  private active: ActiveLogin<T> | null = null

  constructor(private readonly deps: LoginCoordinatorDeps<T>) {}

  /** Opens the browser and returns at once; a previous login is cancelled. */
  async start(): Promise<void> {
    this.cancel()
    const session = await this.deps.startSession()
    // Collected by `wait`; never an unhandled rejection when nobody waits.
    const { outcome, abort } = abortable(session.result.then((grant) => this.deps.signIn(grant)))
    this.active = { session, outcome, abort }
    await this.deps.openBrowser(session.authorizeUrl).catch(() => {})
  }

  /** Pasted access token: same background sign-in, collected with `wait`. */
  startWithToken(accessToken: string): void {
    this.cancel()
    const { outcome, abort } = abortable(this.deps.signIn({ accessToken, expiresAt: 0 }))
    this.active = { session: null, outcome, abort }
  }

  /**
   * Waits up to `windowMs` for the login to finish. `done: false` means keep
   * waiting; a rejection carries the login error (cancelled, timed out, bad
   * callback, sign-in failure).
   */
  async wait(windowMs = 20_000): Promise<LoginWaitResult<T>> {
    const active = this.active
    if (!active) throw new Error('登录已取消')
    let timer: ReturnType<typeof setTimeout> | undefined
    const pending = new Promise<LoginWaitResult<T>>((resolve) => {
      timer = setTimeout(() => resolve({ done: false }), windowMs)
    })
    try {
      const result = await Promise.race([active.outcome.then((status) => ({ done: true as const, status })), pending])
      if (result.done && this.active === active) this.active = null
      return result
    } catch (error) {
      if (this.active === active) this.active = null
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  cancel(): void {
    const active = this.active
    this.active = null
    active?.session?.cancel()
    active?.abort(new Error('登录已取消'))
  }
}
