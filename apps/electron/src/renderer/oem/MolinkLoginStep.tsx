/**
 * MoLink sign-in step (OEM). Replaces the provider picker as the first screen
 * of onboarding: browser login (primary) or a pasted access token (fallback).
 * "Use another AI provider" still reaches the upstream picker.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink, KeyRound, LogIn } from 'lucide-react'
import { MOLINK_ACCESS_TOKEN_SETTINGS_URL, MOLINK_ORIGIN } from '@molink/oem/brand'
import type { MolinkStatus } from '@molink/oem/account'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { StepFormLayout, StepActions, ContinueButton, BackButton } from '@/components/onboarding/primitives'
import { MolinkMark } from './MolinkMark'
import { molinkBrowserLogin, molinkTokenLogin } from './molink-login'

interface MolinkLoginStepProps {
  /** Called once a MoLink token is stored and at least one group is connected. */
  onSignedIn: (status: MolinkStatus) => void
  /** Falls back to the upstream provider picker. */
  onUseOtherProvider?: () => void
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export function MolinkLoginStep({ onSignedIn, onUseOtherProvider }: MolinkLoginStepProps) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<'browser' | 'paste'>('browser')
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<MolinkStatus>) => {
    setBusy(true)
    setError(null)
    try {
      onSignedIn(await action())
    } catch (err) {
      const text = errorText(err)
      if (!text.includes('登录已取消')) setError(text)
    } finally {
      setBusy(false)
    }
  }

  const cancel = () => {
    void window.electronAPI.molinkCancelLogin()
    setBusy(false)
  }

  return (
    <StepFormLayout
      iconElement={<MolinkMark className="size-14" />}
      title={mode === 'browser' ? t('molink.login.title') : t('molink.login.pasteTitle')}
      description={mode === 'browser' ? t('molink.login.description') : t('molink.login.pasteHint')}
      actions={
        mode === 'browser' ? (
          <StepActions>
            {busy ? (
              <>
                <ContinueButton loading loadingText={t('molink.login.waiting')} />
                <BackButton onClick={cancel}>{t('molink.login.cancel')}</BackButton>
              </>
            ) : (
              <ContinueButton onClick={() => run(() => molinkBrowserLogin())}>
                <LogIn className="mr-2 size-4" />
                {t('molink.login.browser')}
              </ContinueButton>
            )}
            <Button variant="ghost" size="lg" disabled={busy} onClick={() => { setMode('paste'); setError(null) }}>
              <KeyRound className="mr-2 size-4" />
              {t('molink.login.pasteToggle')}
            </Button>
          </StepActions>
        ) : (
          <StepActions>
            <ContinueButton
              loading={busy}
              disabled={!token.trim()}
              onClick={() => run(() => molinkTokenLogin(token.trim()))}
            >
              {t('molink.login.pasteSubmit')}
            </ContinueButton>
            <BackButton disabled={busy} onClick={() => { setMode('browser'); setError(null) }}>
              {t('molink.login.cancel')}
            </BackButton>
          </StepActions>
        )
      }
    >
      <div className="flex w-full flex-col gap-3">
        {mode === 'paste' && (
          <>
            <Input
              autoFocus
              type="password"
              value={token}
              placeholder={t('molink.login.pastePlaceholder')}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && token.trim() && !busy) void run(() => molinkTokenLogin(token.trim()))
              }}
            />
            <Button variant="link" size="sm" className="self-start" onClick={() => window.electronAPI.openUrl(MOLINK_ACCESS_TOKEN_SETTINGS_URL)}>
              <ExternalLink className="mr-1 size-3.5" />
              {t('molink.login.openTokenPage')}
            </Button>
          </>
        )}
        {error && <p className="text-body-sm text-destructive">{error}</p>}
        <div className="flex items-center justify-between text-body-sm text-muted-foreground">
          <span>
            {t('molink.login.noAccount')}{' '}
            <Button variant="link" size="sm" onClick={() => window.electronAPI.openUrl(`${MOLINK_ORIGIN}/register`)}>
              {t('molink.login.register')}
            </Button>
          </span>
          {onUseOtherProvider && (
            <Button variant="link" size="sm" disabled={busy} onClick={onUseOtherProvider}>
              {t('molink.login.otherProviders')}
            </Button>
          )}
        </div>
      </div>
    </StepFormLayout>
  )
}
