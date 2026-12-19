import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarCheck, CalendarDays, Loader2 } from 'lucide-react'
import { MOLINK_CHECKIN_WIDGET, MOLINK_ORIGIN } from '@molink/oem/brand'
import type { CheckinResult } from '@molink/oem/relay'
import { refreshMolinkStatus } from './molink-store'

type MenuState = CheckinResult | { state: 'loading' | 'claiming' | 'verify' }

// Only the challenge runs in this frame. No account data crosses the MessagePort.
function Verification({ onResult }: { onResult: (proof: string | null) => void }) {
  const { t } = useTranslation()
  const port = useRef<MessagePort | null>(null)
  const latest = useRef(onResult)
  latest.current = onResult
  useEffect(() => {
    const timeout = setTimeout(() => latest.current(null), 90_000)
    return () => {
      clearTimeout(timeout)
      port.current?.close()
    }
  }, [])

  return (
    <iframe title={t('molink.checkin.verify')} src={MOLINK_CHECKIN_WIDGET}
      className="mx-auto h-[150px] w-[160px] border-0" referrerPolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin"
      onLoad={event => {
        const { port1, port2 } = new MessageChannel()
        port.current?.close()
        port.current = port1
        port1.onmessage = ({ data }) => {
          port1.close()
          latest.current(typeof data === 'string' && data.length > 0 && data.length <= 2048 ? data : null)
        }
        event.currentTarget.contentWindow?.postMessage('molink-checkin', MOLINK_ORIGIN, [port2])
      }} />
  )
}

export function DailyCheckin({ accountId, onAuthorize }: { accountId: number; onAuthorize: () => void }) {
  const { t } = useTranslation()
  const [result, setResult] = useState<MenuState>({ state: 'loading' })
  const { state } = result

  useEffect(() => {
    if (state === 'claiming' || state === 'verify') return
    let cancelled = false
    // Refresh across a server-day boundary while the menu stays open.
    const timer = setTimeout(async () => {
      try {
        const current = await window.electronAPI.molinkCheckin('status', accountId)
        if (!cancelled) setResult(current)
      } catch {
        if (!cancelled) setResult({ state: 'error' })
      }
    }, state === 'loading' ? 0 : 60_000)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [accountId, result])

  async function claim(proof?: string) {
    setResult({ state: 'claiming' })
    try {
      const current = proof
        ? await window.electronAPI.molinkCheckin('claim', accountId, proof)
        : await window.electronAPI.molinkCheckin('claim', accountId)
      setResult(current)
      if (current.state === 'checked') void refreshMolinkStatus(true)
    } catch {
      setResult({ state: 'error' })
    }
  }

  function activate() {
    if (result.state === 'available') {
      if (result.turnstile) setResult({ state: 'verify' })
      else void claim()
    } else if (state === 'authorize') onAuthorize()
    else if (state === 'verify') setResult({ state: 'available', turnstile: true })
    else if (state === 'error' || state === 'limited') setResult({ state: 'loading' })
  }

  if (state === 'disabled') return null
  const busy = state === 'loading' || state === 'claiming'
  const checked = result.state === 'checked'
  const Icon = busy ? Loader2 : checked ? CalendarCheck : CalendarDays
  return (
    <div className="mb-1">
      <button type="button" disabled={busy || checked} onClick={activate}
        className="flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-label enabled:hover:bg-fill-hover focus-visible:bg-fill-hover">
        <Icon aria-hidden className={`size-4 shrink-0 ${busy ? 'animate-spin' : ''} ${checked ? 'text-emerald-600 dark:text-emerald-400' : 'text-secondary'}`} />
        <span className="flex-1">{t(checked ? 'molink.checkin.checked' : 'molink.menu.checkin')}</span>
        <span aria-live="polite" className={`text-label-sm tabular-nums ${checked ? 'text-emerald-700 dark:text-emerald-400' : busy ? 'text-secondary' : 'text-accent'}`}>
          {checked ? '+' + result.rewardUsd.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 })
            : t(`molink.checkin.${state === 'verify' ? 'cancel' : state}`)}
        </span>
      </button>
      {(state === 'error' || state === 'authorize') && (
        <p role="status" className="px-2.5 pb-1 text-label-sm text-secondary">{t(`molink.checkin.${state}Hint`)}</p>
      )}
      {state === 'verify' && (
        <div className="space-y-1 py-1 text-center text-label-sm text-secondary">
          <div role="status">{t('molink.checkin.verify')}</div>
          <Verification onResult={proof => proof ? void claim(proof) : setResult({ state: 'error' })} />
        </div>
      )}
    </div>
  )
}
