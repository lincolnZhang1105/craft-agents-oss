import { useEffect, useRef } from 'react'
import { atom, useAtomValue } from 'jotai'
import { selectAtom } from 'jotai/utils'
import { useTranslation } from 'react-i18next'
import { sessionAtomFamily, sessionMetaMapAtom, backgroundTasksAtomFamily } from '@/atoms/sessions'
import { navigate, routes } from '@/lib/navigate'
import type { TraySession } from '../../oem/tray-bridge'
import { accountDisplay } from './account-display'
import { useMolinkStatus } from './molink-store'
import { activeTaskCount } from './tray-count'
import { listenForNotificationPreference } from './tray-notifications'

// Stable selectors isolate this subscription from streamed text and elapsed time.
const processing = (session: { isProcessing?: boolean } | null) => session?.isProcessing
const sessionsAtom = atom(get => {
  const sessions: TraySession[] = []
  for (const meta of get(sessionMetaMapAtom).values()) {
    if (meta.hidden) continue
    const busy = get(selectAtom(sessionAtomFamily(meta.id), processing)) ?? meta.isProcessing
    const children = get(selectAtom(backgroundTasksAtomFamily(meta.id), activeTaskCount))
    const count = children || (busy ? 1 : 0)
    if (count) sessions.push({ id: meta.id, name: meta.name?.slice(0, 64) || '', count })
  }
  return sessions
})

// Mount only in a ready Windows workspace, never in onboarding or web clients.
export function TraySync({ onNewChat, onNotifications }: {
  onNewChat: () => void, onNotifications: (enabled: boolean) => void
}) {
  useEffect(() => listenForNotificationPreference(onNotifications), [onNotifications])
  const { i18n } = useTranslation()
  const chinese = i18n.language?.startsWith('zh') ?? true
  const { amount } = accountDisplay(useMolinkStatus())
  const sessions = useAtomValue(sessionsAtom)
  const onNew = useRef(onNewChat)
  onNew.current = onNewChat
  const last = useRef('')
  useEffect(() => {
    const status = { sessions, amount, chinese }
    const serialized = JSON.stringify(status)
    if (last.current !== serialized) window.molinkTray?.publish(status)
    last.current = serialized
  }, [sessions, amount, chinese])

  useEffect(() => {
    const unsubscribe = window.molinkTray?.listen(action => {
      if (action.type === 'new') onNew.current()
      else if (action.type === 'settings') navigate(routes.view.settings('app'))
      else navigate(routes.view.allSessions(action.id))
    })
    return () => {
      unsubscribe?.()
      last.current = ''
      window.molinkTray?.publish({ sessions: [], amount: null, chinese: true })
    }
  }, [])
  return null
}
