import { describe, expect, test } from 'bun:test'
import type { UpdateInfo } from '../../shared/types'
import { createUpdateSchedule } from './update-schedule'

const idle: UpdateInfo = {
  available: false, currentVersion: '1.0.0', latestVersion: null, downloadState: 'idle', downloadProgress: 0,
}

function fixture(check: () => Promise<UpdateInfo> = async () => idle) {
  let task: { delay: number; fire: () => void } | undefined
  let checks = 0
  const monitor = createUpdateSchedule(() => { checks++; return check() }, (delay, fire) => {
    expect(task).toBeUndefined()
    task = { delay, fire }
    return () => { task = undefined }
  })
  return {
    monitor,
    checks: () => checks,
    next: () => task?.delay,
    async tick() {
      if (!task) throw new Error('No pending check')
      const run = task.fire
      task = undefined
      run()
      await Promise.resolve()
    },
  }
}

describe('Workbench update schedule', () => {
  test('polls every 30 minutes and combines repeated wake events', async () => {
    const f = fixture()
    expect(f.next()).toBe(1_800_000)
    await f.tick()
    expect(f.next()).toBe(1_800_000)
    f.monitor.suspend()
    expect(f.next()).toBeUndefined()
    f.monitor.resume()
    f.monitor.resume()
    expect(f.next()).toBe(5000)
    await f.tick()
    expect(f.checks()).toBe(2)
    expect(f.next()).toBe(1_800_000)
  })

  test('retries both checks and delayed download failures, then resets after success', async () => {
    let next: UpdateInfo['downloadState'] = 'error'
    const f = fixture(async () => ({ ...idle, downloadState: next }))
    await f.tick()
    expect(f.next()).toBe(60_000)
    next = 'downloading'
    for (const minutes of [5, 15, 30, 30]) {
      await f.tick()
      expect(f.next()).toBeUndefined()
      f.monitor.changed('error')
      expect(f.next()).toBe(minutes * 60_000)
    }
    next = 'idle'
    await f.tick()
    expect(f.next()).toBe(1_800_000)
    f.monitor.changed('error')
    expect(f.next()).toBe(60_000)
  })

  test('manual downloads and installs suppress wake checks', () => {
    const f = fixture()
    for (const state of ['downloading', 'ready', 'installing'] as const) {
      f.monitor.changed(state)
      f.monitor.resume()
      expect(f.next()).toBeUndefined()
    }
  })

  test('rejecting checks retry and quit never leaves a timer', async () => {
    const f = fixture(async () => { throw new Error('offline') })
    await f.tick()
    expect(f.next()).toBe(60_000)
    f.monitor.dispose()
    f.monitor.resume()
    f.monitor.changed('error')
    expect(f.next()).toBeUndefined()
  })

  test('a wake or quit while checking cannot create competing timers', async () => {
    let finish!: (result: UpdateInfo) => void
    const f = fixture(() => new Promise(resolve => { finish = resolve }))
    await f.tick()
    f.monitor.resume()
    expect(f.next()).toBeUndefined()
    f.monitor.dispose()
    finish(idle)
    await Promise.resolve()
    expect(f.next()).toBeUndefined()
    expect(f.checks()).toBe(1)
  })
})
