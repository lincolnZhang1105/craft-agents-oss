import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { App } from 'electron'

// Electron derives both paths from productName. Reuse the original profile
// before Chromium opens cookies, local storage or the single-instance lock.
export function reuseWorkbenchProfile(app: Pick<App, 'isPackaged' | 'getPath' | 'setPath'>) {
  if (!app.isPackaged) return
  const legacy = join(app.getPath('appData'), 'MoLink Workbench')
  if (!existsSync(legacy)) return
  app.setPath('userData', legacy)
  app.setPath('sessionData', legacy)
}
