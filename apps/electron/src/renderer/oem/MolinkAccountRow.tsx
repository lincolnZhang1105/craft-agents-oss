import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, ChevronsUpDown, RefreshCw, UserRound } from 'lucide-react'
import { MOLINK_TOPUP_URL } from '@molink/oem/brand'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { accountDisplay } from './account-display'
import { molinkBrowserLogin } from './molink-login'
import { refreshMolinkStatus, useMolinkStatus } from './molink-store'

export function MolinkAccountRow() {
  const { t } = useTranslation()
  const status = useMolinkStatus()
  const [busy, setBusy] = useState<'login' | 'refresh' | null>(null)
  const [loginFailed, setLoginFailed] = useState(false)
  if (!window.electronAPI?.molinkGetStatus) return null

  const { state, account, username, name, initials, amount, balance } = accountDisplay(status)
  const title = name || t('molink.account.title')
  const label = t(`molink.account.${state}`)
  const low = balance !== null && balance < 1
  const needsLogin = state === 'expired' || state === 'signedOut'
  const summary = amount === null
    ? state === 'signedIn' ? t('molink.balance.unavailable') : label
    : t('molink.balance.label') + ' ' + amount

  async function refresh() {
    setBusy('refresh')
    try {
      await refreshMolinkStatus(true)
    } finally {
      setBusy(null)
    }
  }

  async function login() {
    setBusy('login')
    setLoginFailed(false)
    try {
      await molinkBrowserLogin()
    } catch (error) {
      if (!String(error).includes('登录已取消')) setLoginFailed(true)
    } finally {
      await refreshMolinkStatus(true)
      setBusy(null)
    }
  }

  return (
    // The sidebar uses a roving keyboard handler. Keep Space/Enter and arrow
    // keys local to the account button and its portalled popover.
    <div className="shrink-0 px-2 pb-2" onKeyDown={event => event.stopPropagation()}>
      <Popover onOpenChange={open => { if (open) void refreshMolinkStatus() }}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={[title, label, amount && summary].filter(Boolean).join(' · ')}
            className="flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-fill-hover data-[state=open]:bg-fill-hover focus-visible:ring-2 focus-visible:ring-accent">
            <span aria-hidden className="relative grid size-8 shrink-0 place-items-center rounded-full bg-accent/10 text-label font-medium text-accent">
              {initials || <UserRound className="size-4" />}
              <span className={cn('absolute right-0 bottom-0 size-2.5 rounded-full border-2 border-background',
                state === 'signedIn' ? 'bg-emerald-500' : state === 'expired' ? 'bg-amber-500' : 'bg-foreground/40')} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-label font-medium text-foreground" title={title}>{title}</span>
              <span className={cn('block truncate text-label-sm tabular-nums',
                low || state === 'expired' ? 'text-amber-700 dark:text-amber-400' : 'text-secondary')} title={summary}>{summary}</span>
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-secondary" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" sideOffset={6} collisionPadding={8}
          aria-label={t('molink.account.title')}
          className="max-h-[var(--radix-popover-content-available-height)] w-64 max-w-[calc(100vw-16px)] overflow-y-auto p-3.5 text-label">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium" title={title}>{title}</div>
              <div className="text-label-sm text-secondary">
                {username && username !== title && <span className="block truncate" title={username}>@{username}</span>}{label}
              </div>
            </div>
            <button type="button" disabled={busy !== null} onClick={refresh}
              title={t('molink.account.refresh')} aria-label={t('molink.account.refresh')}
              className="rounded-md p-1.5 text-secondary hover:bg-fill-hover hover:text-foreground disabled:opacity-50">
              <RefreshCw className={cn('size-3.5', busy === 'refresh' && 'animate-spin')} />
            </button>
          </div>
          {account && (
            <>
              <div className="mt-3 border-t border-separator pt-3">
                <div className="text-label-sm text-secondary">{t('molink.balance.label')} · USD</div>
                <div className="mt-0.5 break-all text-xl font-semibold tabular-nums tracking-tight">{amount ?? '—'}</div>
                {low && <div className="text-label-sm text-amber-700 dark:text-amber-400">{t(balance <= 0 ? 'molink.account.empty' : 'molink.account.low')}</div>}
              </div>
              <dl className="my-3 space-y-1.5">
                {account.group && <div className="flex justify-between gap-2">
                  <dt className="shrink-0 text-secondary">{t('molink.account.group')}</dt>
                  <dd className="truncate" title={account.group}>{account.group}</dd>
                </div>}
                <div className="flex justify-between gap-2">
                  <dt className="text-secondary">{t('molink.account.connected')}</dt>
                  <dd className="tabular-nums">{status?.groups.filter(group => group.connected).length}</dd>
                </div>
              </dl>
              <button type="button" onClick={() => void window.electronAPI.openUrl(MOLINK_TOPUP_URL)}
                className="flex w-full items-center justify-center gap-1 rounded-md bg-fill-hover py-2 font-medium hover:bg-foreground/10">
                {t('molink.balance.topUp')}<ArrowUpRight className="size-3.5" />
              </button>
            </>
          )}
          {busy === 'login' ? (
            <div className="mt-3 text-label-sm" role="status">
              {t('molink.login.waiting')}
              <button type="button" className="ml-1 text-accent" onClick={() => void window.electronAPI.molinkCancelLogin().catch(() => setLoginFailed(true))}>{t('molink.login.cancel')}</button>
            </div>
          ) : needsLogin && (
            <>
              {loginFailed && <p role="alert" className="mt-2 text-destructive">{t('molink.account.loginFailed')}</p>}
              <button type="button" disabled={busy !== null} onClick={login}
                className="mt-3 w-full rounded-md bg-fill-hover py-2 font-medium hover:bg-foreground/10">
                {t(state === 'expired' ? 'molink.balance.reSignIn' : 'molink.balance.signIn')}
              </button>
            </>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}
