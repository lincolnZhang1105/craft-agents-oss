/**
 * MoLink balance chip (OEM), mounted in the composer toolbar next to the
 * context meter. Shows the account balance in USD; click opens the top-up
 * page. Shows a sign-in prompt when the MoLink token is missing or revoked.
 */
import { useTranslation } from 'react-i18next'
import { Wallet } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@craft-agent/ui'
import { MOLINK_TOPUP_URL } from '@molink/oem/brand'
import { cn } from '@/lib/utils'
import { formatUsd, refreshMolinkStatus, useMolinkStatus } from './molink-store'
import { molinkBrowserLogin } from './molink-login'
import { useContext } from 'react'
import { AccountInSidebar } from './AccountShortcuts'

export function MolinkBalanceChip({ compact = false }: { compact?: boolean }) {
  const inSidebar = useContext(AccountInSidebar)
  return inSidebar ? null : <ComposerBalance compact={compact} />
}

function ComposerBalance({ compact }: { compact: boolean }) {
  const { t } = useTranslation()
  const status = useMolinkStatus()
  if (!status?.signedIn) return null

  const balance = status.account?.balanceUsd
  const low = balance !== undefined && balance < 1
  const label = status.needsSignIn
    ? t('molink.balance.reSignIn')
    : balance === undefined
      ? t('molink.balance.unavailable')
      : formatUsd(balance)

  const onClick = () => {
    if (status.needsSignIn) {
      void molinkBrowserLogin().catch(() => {}).finally(() => refreshMolinkStatus(true))
      return
    }
    void window.electronAPI.openUrl(MOLINK_TOPUP_URL)
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          className={cn(
            'input-toolbar-btn motion-press inline-flex h-control shrink-0 items-center gap-1.5 rounded-full px-2.5 text-label-sm tabular-nums',
            low || status.needsSignIn ? 'text-warning' : 'text-secondary',
          )}
        >
          <Wallet className="size-3.5 shrink-0" />
          {!compact && <span>{label}</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {status.needsSignIn
          ? status.error
          : `${t('molink.balance.label')} ${label}${status.profile?.displayName ? ` · ${status.profile.displayName}` : ''} — ${t('molink.balance.topUp')}`}
      </TooltipContent>
    </Tooltip>
  )
}
