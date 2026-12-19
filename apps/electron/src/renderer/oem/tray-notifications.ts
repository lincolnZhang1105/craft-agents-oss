// An active turn already produces a native notification on completion.
// Only announce a detached task when its parent is idle, before the chip is updated.
export function detachedCompletion(
  session: { hidden?: boolean, isProcessing?: boolean } | null,
  tasks: readonly { id: string, status: string }[],
  event: { taskId: string, status?: string },
): boolean {
  return !!session && !session.hidden && !session.isProcessing
    && (!event.status || event.status === 'completed')
    && tasks.some(t => t.id === event.taskId && (t.status === 'running' || t.status === 'stale'))
}

// Upstream App loads notifications on mount. Keep open tray windows in sync
// with subsequent changes without persisting a second preference.
const channel = 'molink:tray:notifications'
export function notificationPreferenceChanged(enabled: boolean) {
  if (!window.molinkTray) return
  const sender = new BroadcastChannel(channel)
  sender.postMessage(enabled)
  sender.close()
}

export function listenForNotificationPreference(update: (enabled: boolean) => void) {
  const receiver = new BroadcastChannel(channel)
  receiver.onmessage = event => { if (typeof event.data === 'boolean') update(event.data) }
  return () => receiver.close()
}
