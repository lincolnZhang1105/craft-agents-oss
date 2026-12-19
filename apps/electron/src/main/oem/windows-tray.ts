import { app, ipcMain, Menu, nativeImage, Tray, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { WindowManager } from '../window-manager'
import { trayChannels, type TrayAction, type TrayPreferences, type TrayStatus } from '../../oem/tray-bridge'
import { revealTrayWindow, setTrayPolicy } from './tray-window'
import { parseTrayStatus, runningSessions } from './tray-status'

type Services = {
  quitting: () => boolean
  ready: () => boolean
  check: () => Promise<unknown>
  warn: (message: string, error: unknown) => void
}

function loadIcons() {
  const paths = ['resources', '../resources'].map(dir => join(__dirname, dir, 'icon.png'))
  const icon = nativeImage.createFromPath(paths.find(path => existsSync(path)) ?? '')
  if (icon.isEmpty()) throw new Error('Missing Workbench icon')
  const idle = icon.resize({ width: 32, height: 32 })
  const bitmap = idle.toBitmap()
  // Small high-contrast activity dot on the existing 32px icon (BGRA).
  for (let y = 18; y < 32; y++) for (let x = 18; x < 32; x++) {
    const r = Math.hypot(x - 24, y - 24)
    if (r <= 7) bitmap.writeUInt32LE(r <= 5 ? 0xff34d399 : 0xff101828, (y * 32 + x) * 4)
  }
  return { idle, busy: nativeImage.createFromBitmap(bitmap, { width: 32, height: 32 }) }
}

export function installWindowsTray(windows: WindowManager, services: Services) {
  const path = join(app.getPath('userData'), 'molink-close-to-tray.disabled')
  const launcher = join(dirname(process.execPath), 'MoLinkLauncher.exe')
  const loginAvailable = app.isPackaged && existsSync(launcher)
  const status = new WeakMap<BrowserWindow, TrayStatus>()
  let enabled = !existsSync(path)
  let tray: Tray | undefined
  let lastCount = -1
  let lastTip = ''
  let hinted = false
  let lastFocused: BrowserWindow | undefined
  const available = () => !!tray && !tray.isDestroyed()
  const active = () => {
    const managed = windows.getAllWindows()
    const focused = windows.getFocusedWindow()
    return managed.find(m => m.window === focused)?.window
      ?? managed.find(m => m.window === lastFocused)?.window
      ?? managed[0]?.window
  }
  const tasks = () => runningSessions(windows.getAllWindows().map(({ window }) => ({
    window, workspace: windows.getWorkspaceForWindow(window.webContents.id) ?? '', status: status.get(window),
  })))
  const chinese = () => {
    const win = active()
    return win ? status.get(win)?.chinese ?? true : true
  }

  function open(win: BrowserWindow | undefined = active(), action?: TrayAction) {
    if (!win || win.isDestroyed() || services.quitting()) return
    revealTrayWindow(win)
    if (win.isMinimized()) win.restore()
    if (!win.isVisible()) win.show()
    win.focus()
    if (action) win.webContents.send(trayChannels.action, action)
  }

  function showMenu() {
    if (!available()) return
    const win = active()
    const zh = chinese()
    const amount = win && status.get(win)?.amount
    const running = tasks()
    const count = running.reduce((n, task) => n + task.count, 0)
    const ready = services.ready()
    const items: Electron.MenuItemConstructorOptions[] = [
      { label: zh ? '打开工作台' : 'Open Workbench', click: () => open(win) },
      { label: zh ? '新建会话' : 'New chat', enabled: !!win && status.has(win), click: () => open(win, { type: 'new' }) },
      {
        label: (zh ? '后台任务' : 'Running tasks') + ' (' + count + ')', enabled: count > 0,
        submenu: running.map(({ window, name, id, count }, i) => ({
          label: (name || (zh ? '会话 ' : 'Chat ') + (i + 1)) + (count > 1 ? ' × ' + count : ''),
          click: () => open(window, { type: 'session', id }),
        })),
      },
      { type: 'separator' },
      { label: (zh ? '账户余额  ' : 'Balance  ') + (amount ?? '—'), enabled: false },
      {
        label: ready ? (zh ? '更新已就绪…' : 'Update ready…') : (zh ? '检查更新' : 'Check for updates'),
        enabled: app.isPackaged && !!win && status.has(win),
        click: () => {
          open(win, { type: 'settings' })
          if (!ready) void services.check().catch(err => services.warn('Tray update check failed', err))
        },
      },
      { label: zh ? '设置' : 'Settings', enabled: !!win && status.has(win), click: () => open(win, { type: 'settings' }) },
      { type: 'separator' },
      { label: zh ? '退出 MoLink Workbench' : 'Quit MoLink Workbench', click: () => app.quit() },
    ]
    tray!.popUpContextMenu(Menu.buildFromTemplate(items))
  }

  let icons: ReturnType<typeof loadIcons>
  function refresh() {
    if (!tray || tray.isDestroyed()) return
    const count = tasks().reduce((n, task) => n + task.count, 0)
    const tip = 'MoLink Workbench' + (count ? ' · ' + count + (chinese() ? ' 个任务运行中' : ' running') : '')
    if (tip !== lastTip) tray.setToolTip(tip)
    if (!!count !== (lastCount > 0)) tray.setImage(count ? icons.busy : icons.idle)
    lastTip = tip
    lastCount = count
  }

  function sender(event: IpcMainEvent | IpcMainInvokeEvent) {
    if (event.senderFrame !== event.sender.mainFrame) return
    return windows.getAllWindows().find(({ window }) => window.webContents === event.sender)?.window
  }
  ipcMain.handle(trayChannels.preferences, (event, key: unknown, value: unknown): TrayPreferences => {
    if (!sender(event)) throw new Error('Not a workspace window')
    if (key !== undefined) {
      if (typeof value !== 'boolean') throw new Error('Invalid preference')
      if (key === 'closeToTray') {
        if (value) rmSync(path, { force: true })
        else writeFileSync(path, 'disabled\n')
        enabled = value
      } else if (key === 'openAtLogin' && loginAvailable) {
        app.setLoginItemSettings({ openAtLogin: value, path: launcher, name: 'com.getmolinkapi.workbench' })
      } else throw new Error('Unsupported preference')
    }
    return {
      closeToTray: enabled, trayAvailable: available(), loginAvailable,
      openAtLogin: loginAvailable && app.getLoginItemSettings({ path: launcher }).executableWillLaunchAtLogin,
    }
  })

  try {
    icons = loadIcons()
    tray = new Tray(icons.idle)
    tray.on('click', () => open())
    tray.on('double-click', () => open())
    tray.on('right-click', showMenu)
    tray.on('balloon-click', () => open())
    refresh()
  } catch (err) {
    tray?.destroy()
    services.warn('Tray unavailable, retaining normal Windows close behavior', err)
    return
  }
  setTrayPolicy({
    canHide: () => enabled && available() && !services.quitting(),
    didHide: () => {
      if (hinted || !tray) return
      hinted = true
      try {
        tray.displayBalloon({ title: 'MoLink Workbench', respectQuietTime: true, noSound: true,
          content: chinese() ? '工作台仍在后台运行。点击托盘图标恢复，右键可退出。' : 'Running in the background. Click the icon to restore or right-click to quit.' })
      } catch (err) { services.warn('Tray hint unavailable', err) }
    },
  })
  ipcMain.on(trayChannels.status, (event, payload: unknown) => {
    const win = sender(event)
    if (!win) return
    const next = parseTrayStatus(payload)
    if (!next) return
    if (!status.has(win)) {
      win.on('focus', () => { lastFocused = win; refresh() })
      win.webContents.on('did-start-navigation', (_event, _url, inPage, mainFrame) => {
        if (mainFrame && !inPage) {
          status.set(win, { chinese: true, amount: null, sessions: [] })
          refresh()
        }
      })
      win.once('closed', () => {
        if (lastFocused === win) lastFocused = undefined
        refresh()
      })
    }
    status.set(win, next)
    refresh()
  })
  app.once('will-quit', () => {
    setTrayPolicy()
    tray?.destroy()
  })
}
