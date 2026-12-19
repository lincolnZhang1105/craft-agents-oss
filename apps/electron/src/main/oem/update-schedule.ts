import type { UpdateInfo } from '../../shared/types'

type State = UpdateInfo['downloadState']
type Timer = (delayMs: number, callback: () => void) => () => void
const minute = 60_000
const retries = [minute, 5 * minute, 15 * minute]
const interval = 30 * minute
const later: Timer = (delay, run) => {
  const timer = setTimeout(run, delay)
  timer.unref()
  return () => clearTimeout(timer)
}

/** One timer per main process. The existing launch and manual checks use the same updater. */
export function createUpdateSchedule(check: () => Promise<UpdateInfo>, timer: Timer = later) {
  let cancel: (() => void) | undefined
  let stopped = false
  let checking = false
  let suspended = false
  let state: State = 'idle'
  let failures = 0

  function schedule(delay: number) {
    cancel?.()
    cancel = undefined
    if (stopped || suspended || checking || (state !== 'idle' && state !== 'error')) return
    cancel = timer(delay, () => { void run() })
  }

  function planNext() {
    if (state === 'idle') failures = 0
    schedule(state === 'error' ? retries[failures++] ?? interval : interval)
  }

  async function run() {
    checking = true
    try {
      state = (await check()).downloadState
    } catch {
      state = 'error'
    } finally {
      checking = false
      planNext()
    }
  }

  // A successful check can be followed by a failed asynchronous download.
  // Do not reset backoff until a no-update check succeeds or the app restarts.
  schedule(interval)
  return {
    changed(next: State) {
      state = next
      if (!checking) planNext()
    },
    suspend() {
      suspended = true
      cancel?.()
      cancel = undefined
    },
    resume() {
      suspended = false
      schedule(5_000)
    },
    dispose() {
      stopped = true
      cancel?.()
      cancel = undefined
    },
  }
}
