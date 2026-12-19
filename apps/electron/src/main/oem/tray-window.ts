import type { BrowserWindow } from 'electron'

// Called only after the renderer has handled Ctrl+W layers and confirmed close.
// Keep the regular destroy path for a hung renderer or unavailable tray.
type TrayPolicy = { canHide: () => boolean, didHide: () => void }
let policy: TrayPolicy | undefined
const hidden = new WeakSet<BrowserWindow>()

export function setTrayPolicy(value?: TrayPolicy) {
  policy = value
}

export function hideLastWindow(win: BrowserWindow, count: number): boolean {
  if (count !== 1 || !policy?.canHide() || win.isDestroyed() || win.webContents.isCrashed()) return false
  if (hidden.has(win)) return true
  if (!win.isVisible() && !win.isMinimized()) return false
  hidden.add(win)
  win.once('show', () => hidden.delete(win))
  win.hide()
  policy.didHide()
  return true
}

// Never force an unrelated hidden or newly loading window to show.
export function revealTrayWindow(win: BrowserWindow) {
  if (hidden.delete(win) && !win.isDestroyed()) win.show()
}
