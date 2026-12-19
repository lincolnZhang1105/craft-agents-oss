import type { TraySession, TrayStatus } from '../../oem/tray-bridge'

export function parseTrayStatus(value: unknown): TrayStatus | null {
  if (!value || typeof value !== 'object') return null
  const { sessions, amount, chinese } = value as TrayStatus
  if (!Array.isArray(sessions) || sessions.length > 1000 || typeof chinese !== 'boolean') return null
  const valid: TraySession[] = []
  for (const item of sessions) {
    if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 256
      || typeof item.name !== 'string' || !Number.isSafeInteger(item.count) || item.count < 1 || item.count > 10000) return null
    const name = item.name.slice(0, 64).replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().replaceAll('&', '&&')
    valid.push({ id: item.id, name, count: item.count })
  }
  const safeAmount = typeof amount === 'string' && /^-?\$[\d,]{1,22}\.\d{2,3}$/.test(amount) ? amount : null
  return { sessions: valid, amount: safeAmount, chinese }
}

// One workspace can be open in several windows. Send navigation only to
// a window that reported the task and avoid counting the same work twice.
export function runningSessions<T>(sources: { window: T, workspace: string, status?: TrayStatus }[]) {
  const result = new Map<string, TraySession & { window: T }>()
  for (const { window, workspace, status } of sources) {
    for (const session of status?.sessions ?? []) {
      const key = JSON.stringify([workspace, session.id])
      if ((result.get(key)?.count ?? 0) < session.count) result.set(key, { ...session, window })
    }
  }
  return [...result.values()]
}
