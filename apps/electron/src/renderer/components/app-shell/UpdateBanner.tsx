import { useTranslation } from 'react-i18next'
import { Download, RefreshCw } from 'lucide-react'
import { Spinner } from '@craft-agent/ui'
import { Button } from '@/components/ui/button'

/**
 * OEM: a persistent update bar under the top bar. The upstream toast lasts 10
 * seconds and, once dismissed, never comes back for that version, so users on
 * an old build never saw that an update existed. This stays until they install.
 */
export interface UpdateBannerInfo {
  currentVersion: string
  latestVersion: string | null
  downloadState: 'idle' | 'downloading' | 'ready' | 'installing' | 'error'
  downloadProgress: number
}

export function UpdateBanner({
  info,
  onInstall,
}: {
  info: UpdateBannerInfo
  onInstall: () => void
}) {
  const { t } = useTranslation()
  const version = info.latestVersion ?? ''
  const downloading = info.downloadState === 'downloading'
  // MoLink OEM: announce a failed download until the scheduler retries.
  // Remove this branch with main-process retries.
  const failed = info.downloadState === 'error'
  const ready = info.downloadState === 'ready'

  return (
    <div className="shrink-0 border-b border-blue-500/30 bg-blue-500/10 px-4 py-2 text-blue-700 dark:text-blue-300">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {downloading ? <Spinner className="text-base" /> : <Download className="h-4 w-4 shrink-0" />}
          <p className="truncate text-sm font-medium">
            {downloading
              ? t('molink.update.downloading', { version, percent: info.downloadProgress })
              : ready
                ? t('molink.update.ready', { version })
                : t(failed ? 'molink.update.failed' : 'molink.update.available', { version })}
          </p>
        </div>
        {ready && (
          <Button size="sm" onClick={onInstall} className="h-7 shrink-0 gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" />
            {t('molink.update.restart')}
          </Button>
        )}
      </div>
    </div>
  )
}
