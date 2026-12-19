import { useState, type ComponentPropsWithRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, ChevronsUpDown, LogOut, RefreshCw, UserRound, Wallet } from 'lucide-react'
import { MOLINK_TOPUP_URL } from '@molink/oem/brand'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { AccountShortcuts, type AccountActions } from './AccountShortcuts'
import { accountDisplay } from './account-display'
import { DailyCheckin } from './DailyCheckin'
import { molinkBrowserLogin } from './molink-login'
import { refreshMolinkStatus, useMolinkStatus } from './molink-store'

export function MolinkAccountRow({ actions, triggerProps }: {
  actions: AccountActions
  triggerProps?: ComponentPropsWithRef<'button'>
}) {
  const { t } = useTranslation()
  const status = useMolinkStatus()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<'login' | 'refresh' | 'logout' | null>(null)
  const [error, setError] = useState<'loginFailed' | 'logoutFailed' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const { state, account, username, name, initials, amount, balance, showCheckin } = accountDisplay(status)
  const title = name || t('molink.account.title')
  const label = t(`molink.account.${state}`)
  const low = balance !== null && balance < 1
  const needsLogin = state === 'expired' || state === 'signedOut'
  const summary = amount === null
    ? state === 'signedIn' ? t('molink.balance.unavailable') : label
    : t('molink.balance.label') + ' ' + amount
  const connected = status?.groups.filter(group => group.connected).length ?? 0

  function changeOpen(next: boolean) {
    setOpen(next)
    setConfirming(false)
    setError(null)
    if (next) void refreshMolinkStatus()
  }

  async function run(action: 'login' | 'refresh' | 'logout') {
    if (busy) return
    setBusy(action)
    setError(null)
    try {
      if (action === 'login') await molinkBrowserLogin()
      if (action === 'logout') {
        await window.electronAPI.molinkSignOut()
        setConfirming(false)
      }
    } catch (cause) {
      if (action === 'logout') setError('logoutFailed')
      else if (!String(cause).includes('登录已取消')) setError('loginFailed')
    } finally {
      await refreshMolinkStatus(true)
      setBusy(null)
    }
  }

  const avatar = (
    <span aria-hidden className="relative grid size-8 shrink-0 place-items-center rounded-full bg-accent/10 text-label font-medium text-accent">
      {initials || <UserRound className="size-4" />}
      <span className={cn('absolute right-0 bottom-0 size-2.5 rounded-full border-2 border-background',
        state === 'signedIn' ? 'bg-emerald-500' : state === 'expired' ? 'bg-amber-500' : 'bg-foreground/40')} />
    </span>
  )

  return (
    <div className="shrink-0 px-2 pb-2">
      <div className="mx-2 mb-1.5 h-px bg-separator" aria-hidden />
      <Popover open={open} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <button {...triggerProps} type="button"
            aria-label={[title, label, amount && summary, actions.unread && t('molink.menu.unreadAnnouncements')].filter(Boolean).join(' · ')}
            onKeyDown={event => {
              // Leave arrow keys to the sidebar. Native button activation handles Enter and Space.
              if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
            }}
            className="flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-fill-hover data-[state=open]:bg-fill-hover focus-visible:ring-2 focus-visible:ring-accent">
            {avatar}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-label font-medium text-foreground" title={title}>{title}</span>
              <span className={cn('block truncate text-label-sm tabular-nums',
                low || state === 'expired' ? 'text-amber-700 dark:text-amber-400' : 'text-secondary')} title={summary}>{summary}</span>
            </span>
            {actions.unread && <span title={t('molink.menu.unreadAnnouncements')} className="size-1.5 shrink-0 rounded-full bg-accent" />}
            <ChevronsUpDown className="size-3.5 shrink-0 text-secondary" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" sideOffset={6} collisionPadding={8}
          aria-label={t('molink.account.title')} onKeyDown={event => event.stopPropagation()}
          className="max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-16px)] overflow-y-auto p-1.5 text-label">
          <div className="flex items-center gap-2.5 px-2.5 py-2">
            {avatar}
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium" title={title}>{title}</div>
              <div className="truncate text-label-sm text-secondary" title={username}>
                {username && username !== title ? '@' + username + ' · ' : ''}{label}
              </div>
            </div>
            <button type="button" disabled={busy !== null} onClick={() => void run('refresh')}
              title={t('molink.account.refresh')} aria-label={t('molink.account.refresh')}
              className="rounded-md p-1.5 text-secondary hover:bg-fill-hover hover:text-foreground disabled:opacity-50">
              <RefreshCw className={cn('size-3.5', busy === 'refresh' && 'animate-spin')} />
            </button>
          </div>
          {account && (
            <div className="mx-1 mb-2 rounded-lg bg-foreground/[0.04] px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-label-sm text-secondary">
                    <Wallet className="size-3.5" aria-hidden />{t('molink.balance.label')} · USD
                  </div>
                  <div className="mt-0.5 break-all text-lg font-semibold tabular-nums tracking-tight">{amount ?? '—'}</div>
                </div>
                <button type="button" onClick={() => void window.electronAPI.openUrl(MOLINK_TOPUP_URL)}
                  className="flex shrink-0 items-center gap-1 rounded-md bg-foreground px-2.5 py-1.5 text-label-sm font-medium text-background hover:opacity-85">
                  {t('molink.balance.topUp')}<ArrowUpRight className="size-3.5" aria-hidden />
                </button>
              </div>
              {low && <div className="text-label-sm text-amber-700 dark:text-amber-400">{t(balance <= 0 ? 'molink.account.empty' : 'molink.account.low')}</div>}
              <div className="mt-1 flex items-center justify-between gap-2 text-label-sm text-secondary">
                {account.group && <span className="truncate" title={account.group}>{t('molink.account.group')} · {account.group}</span>}
                <span className="shrink-0 tabular-nums">{t('molink.account.connected')} {connected}</span>
              </div>
            </div>
          )}
          {busy === 'login' ? (
            <div className="px-2.5 pb-2 text-label-sm" role="status">
              {t('molink.login.waiting')}
              <button type="button" className="ml-1 text-accent" onClick={() => void window.electronAPI.molinkCancelLogin().catch(() => setError('loginFailed'))}>{t('molink.login.cancel')}</button>
            </div>
          ) : needsLogin && (
            <button type="button" disabled={busy !== null} onClick={() => void run('login')}
              className="mb-2 w-full rounded-md bg-foreground py-2 font-medium text-background hover:opacity-85">
              {t(state === 'expired' ? 'molink.balance.reSignIn' : 'molink.balance.signIn')}
            </button>
          )}
          {error && <p role="alert" className="px-2.5 pb-2 text-label-sm text-destructive">{t(`molink.account.${error}`)}</p>}
          {open && showCheckin && account && !confirming && busy !== 'login' && typeof window.electronAPI.molinkCheckin === 'function' && (
            <DailyCheckin key={account.userId} accountId={account.userId} onAuthorize={() => void run('login')} />
          )}
          <AccountShortcuts actions={actions} close={() => changeOpen(false)} />
          {status?.signedIn && (
            <div className="border-t border-separator pt-1">
              {confirming ? (
                <div className="px-2.5 py-1.5">
                  <p role="alert" className="text-label-sm text-secondary">{t('molink.account.logoutHint')}</p>
                  <div className="mt-2 flex justify-end gap-1">
                    <button type="button" disabled={!!busy} className="rounded-md px-3 py-1.5 hover:bg-fill-hover"
                      onClick={() => { setConfirming(false); setError(null) }}>{t('molink.login.cancel')}</button>
                    <button type="button" disabled={!!busy} className="rounded-md bg-destructive/10 px-3 py-1.5 text-destructive hover:bg-destructive/15"
                      onClick={() => void run('logout')}>{t('molink.account.signOut')}</button>
                  </div>
                </div>
              ) : (
                <button type="button" disabled={!!busy} onClick={() => setConfirming(true)}
                  className="flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-secondary hover:bg-fill-hover hover:text-foreground">
                  <LogOut className="size-4" aria-hidden />{t('molink.menu.logout')}
                </button>
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}
