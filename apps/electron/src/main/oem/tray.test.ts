import { afterEach, describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { parseTrayStatus, runningSessions } from './tray-status'
import { hideLastWindow, revealTrayWindow, setTrayPolicy } from './tray-window'

function fakeWindow() {
  let visible = true
  let shown = 0
  const events = new EventEmitter()
  const win = Object.assign(events, {
    webContents: { isCrashed: () => false },
    isVisible: () => visible,
    isDestroyed: () => false,
    hide() { visible = false },
    show() { visible = true; shown++; events.emit('show') },
  })
  return { win: win as unknown as BrowserWindow, shown: () => shown }
}

describe('Windows close and restore', () => {
  afterEach(() => setTrayPolicy())

  test('missing tray, disabled preference, quit, multiple windows and crashed renderers fail open', () => {
    const { win } = fakeWindow()
    expect(hideLastWindow(win, 1)).toBeFalse()
    setTrayPolicy({ canHide: () => false, didHide: () => {} })
    expect(hideLastWindow(win, 1)).toBeFalse()
    setTrayPolicy({ canHide: () => true, didHide: () => {} })
    expect(hideLastWindow(win, 2)).toBeFalse()
    win.webContents.isCrashed = () => true
    expect(hideLastWindow(win, 1)).toBeFalse()
    expect(win.isVisible()).toBeTrue()
  })

  test('only a tray-hidden window is shown and only once', () => {
    const { win, shown } = fakeWindow()
    let hides = 0
    setTrayPolicy({ canHide: () => true, didHide: () => hides++ })
    revealTrayWindow(win)
    expect(shown()).toBe(0)
    expect(hideLastWindow(win, 1)).toBeTrue()
    expect(hides).toBe(1)
    expect(win.isVisible()).toBeFalse()
    revealTrayWindow(win)
    revealTrayWindow(win)
    expect(shown()).toBe(1)
    expect(hideLastWindow(win, 1)).toBeTrue()
    win.show()
    win.hide()
    revealTrayWindow(win)
    expect(win.isVisible()).toBeFalse()
  })
})

describe('tray status IPC', () => {
  const row = { id: 's', name: 'R&D\n', count: 2 }
  const status = { chinese: true, amount: '$12.00', sessions: [row] }

  test('sanitizes native menu labels and strips extra data', () => {
    const result = parseTrayStatus({ ...status, secret: 'discard', sessions: [{ ...row, output: 'private' }] })
    expect(result).toEqual({ ...status, sessions: [{ ...row, name: 'R&&D' }] })
    expect(parseTrayStatus({ ...status, amount: 'not a balance' })?.amount).toBeNull()
    expect(parseTrayStatus({ ...status, sessions: [{ ...row, count: -1 }] })).toBeNull()
    expect(parseTrayStatus({ ...status, sessions: [null] })).toBeNull()
    expect(parseTrayStatus(null)).toBeNull()
  })

  test('groups mirrored windows by workspace and session, keeping independent workspaces', () => {
    const rows = runningSessions([
      { window: 1, workspace: 'a', status },
      { window: 2, workspace: 'a', status },
      { window: 3, workspace: 'b', status },
      { window: 4, workspace: 'c' },
    ])
    expect(rows.map(r => r.window)).toEqual([1, 3])
    expect(rows.reduce((n, row) => n + row.count, 0)).toBe(4)
  })
})
