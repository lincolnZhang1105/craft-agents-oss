import { expect, test, mock } from 'bun:test'
import { EventEmitter } from 'node:events'
import { MOLINK_CHECKIN_WIDGET } from '@molink/oem/brand'

class TestWindow extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), {
    id: 1, setWindowOpenHandler() {}, send: mock((_channel: string, ..._args: unknown[]) => {}), isDestroyed: () => false,
  })
  isDestroyed() { return false }
  setTitle() {}
  loadFile = mock(() => {})
  loadURL = mock(() => {})
}

// Run in an isolated Bun test file. Exercise the actual BrowserWindow event binding.
mock.module('electron', () => ({
  BrowserWindow: TestWindow, nativeTheme: new EventEmitter(), app: { getName: () => 'Workbench' },
  shell: {}, Menu: {}, clipboard: {},
}))
mock.module('../logger', () => ({ windowLog: { info() {}, warn() {} } }))
mock.module('../context-menu', () => ({ buildContextMenuTemplate() {} }))
mock.module('../zoom', () => ({ applyDefaultZoom() {} }))
mock.module('@craft-agent/shared/config', () => ({ getWorkspaceByNameOrId() {} }))
const { WindowManager } = await import('../window-manager')

function fixture() {
  const win = new WindowManager().createWindow({ workspaceId: 'test' }) as unknown as TestWindow
  win.loadFile.mockClear()
  win.loadURL.mockClear()
  const fail = (url: string, main: boolean, code = -105) =>
    win.webContents.emit('did-fail-load', {}, code, 'failed', url, main)
  return { win, fail }
}

test('failed check-in frame only tells its own window to retry, without sensitive data', () => {
  const { win, fail } = fixture()
  fail(MOLINK_CHECKIN_WIDGET, false)
  expect(win.loadFile).not.toHaveBeenCalled()
  expect(win.loadURL).not.toHaveBeenCalled()
  expect(win.webContents.send.mock.calls).toEqual([['molink:checkin-frame-failed']])
})

test('unrelated child frames and aborted navigations never reload the workspace', () => {
  const { win, fail } = fixture()
  fail('https://example.invalid/', false)
  fail(MOLINK_CHECKIN_WIDGET, false, -3)
  fail('file:///index.html', true, -3)
  expect(win.loadFile).not.toHaveBeenCalled()
  expect(win.loadURL).not.toHaveBeenCalled()
  expect(win.webContents.send).not.toHaveBeenCalled()
})

test('a real main frame failure still loads the workspace fallback', () => {
  const { win, fail } = fixture()
  fail('file:///missing.html', true, -6)
  expect(win.loadFile).toHaveBeenCalledTimes(1)
  expect(win.webContents.send).not.toHaveBeenCalled()
})
