import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingsToggle } from '@/components/settings'
import type { TrayPreferences, TraySetting } from '../../oem/tray-bridge'

export function TraySettings() {
  const { i18n } = useTranslation()
  const zh = i18n.language?.startsWith('zh')
  const [settings, setSettings] = useState<TrayPreferences>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const bridge = window.molinkTray

  useEffect(() => {
    if (!bridge) return
    let active = true
    const refresh = () => bridge.preferences().then(value => {
      if (active) setSettings(value)
    }).catch(() => { if (active) setFailed(true) })
    void refresh()
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh) }
  }, [bridge])

  if (!bridge) return null
  const change = (key: TraySetting) => async (value: boolean) => {
    setSaving(true)
    try {
      const next = await bridge.preferences(key, value)
      setSettings(next)
      setFailed(next[key] !== value)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  return <>
    {settings && <>
      <SettingsToggle
        label={zh ? '关闭窗口时隐藏到系统托盘' : 'Close to the system tray'}
        description={settings.trayAvailable
          ? (zh ? '关闭最后一个窗口后继续运行任务。右键托盘图标可退出。' : 'Keep tasks running after the last window closes. Right-click the tray icon to quit.')
          : (zh ? '系统托盘不可用，关闭最后一个窗口将退出。' : 'Tray unavailable. Closing the last window will quit.')}
        disabled={saving || !settings.trayAvailable}
        checked={settings.trayAvailable && settings.closeToTray}
        onCheckedChange={change('closeToTray')}
      />
      {settings.loginAvailable && <SettingsToggle
        label={zh ? '登录 Windows 时自动启动' : 'Start when I sign in to Windows'}
        description={zh ? '登录后自动打开 MoLink Workbench。' : 'Open MoLink Workbench after signing in.'}
        disabled={saving}
        checked={settings.openAtLogin}
        onCheckedChange={change('openAtLogin')}
      />}
    </>}
    {failed && <p role="alert" className="px-4 py-2 text-label-sm text-destructive">
      {zh ? '无法同步设置，请检查 Windows 启动应用权限并重试。' : 'Could not sync preferences. Check Windows startup permissions and try again.'}
    </p>}
  </>
}
