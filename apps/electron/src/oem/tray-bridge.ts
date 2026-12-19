import type { IpcRenderer, IpcRendererEvent } from 'electron'

export const trayChannels = {
  preferences: 'molink:tray:preferences',
  status: 'molink:tray:status',
  action: 'molink:tray:action',
} as const

export interface TrayPreferences {
  closeToTray: boolean
  openAtLogin: boolean
  trayAvailable: boolean
  loginAvailable: boolean
}

export type TraySetting = 'closeToTray' | 'openAtLogin'
export type TrayAction = { type: 'new' } | { type: 'settings' } | { type: 'session', id: string }
export type TraySession = { id: string, name: string, count: number }
export type TrayStatus = { sessions: TraySession[], amount: string | null, chinese: boolean }

export function createTrayBridge(ipc: IpcRenderer) {
  return {
    preferences: (key?: TraySetting, enabled?: boolean): Promise<TrayPreferences> =>
      ipc.invoke(trayChannels.preferences, key, enabled),
    publish: (status: TrayStatus) => ipc.send(trayChannels.status, status),
    listen(callback: (action: TrayAction) => void) {
      const handler = (_event: IpcRendererEvent, action: TrayAction) => callback(action)
      ipc.on(trayChannels.action, handler)
      return () => { ipc.removeListener(trayChannels.action, handler) }
    },
  }
}

declare global {
  interface Window {
    molinkTray?: ReturnType<typeof createTrayBridge>
  }
}
