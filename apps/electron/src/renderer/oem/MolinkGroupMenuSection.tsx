/**
 * MoLink groups section for the composer's model switcher (OEM).
 *
 * Upstream's switcher renders every connection as a submenu of its models.
 * MoLink groups that are already connected appear there automatically (one
 * connection per group). This section adds the groups the user has not used
 * yet: picking one creates/reuses its hidden key, loads its models and selects
 * the default model, all without the user seeing a key.
 *
 * Also refreshes connected groups' model lists when the menu opens.
 */
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { Spinner } from '@craft-agent/ui'
import { isMolinkConnectionSlug } from '@molink/oem/account'
import { StyledDropdownMenuItem } from '@/components/ui/styled-dropdown'
import { refreshMolinkStatus, useMolinkStatus } from './molink-store'

const MENU_GROUP_LABEL = 'px-2 pt-2 pb-1 text-label-sm font-medium text-tertiary select-none'

interface MolinkGroupMenuSectionProps {
  open: boolean
  /** Connection slugs the switcher already lists. */
  connectedSlugs: string[]
  onPicked: (connectionSlug: string, model: string) => void
}

const refreshedThisOpen = new Set<string>()

export function MolinkGroupMenuSection({ open, connectedSlugs, onPicked }: MolinkGroupMenuSectionProps) {
  const { t } = useTranslation()
  const status = useMolinkStatus()
  const [pending, setPending] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open) {
      refreshedThisOpen.clear()
      return
    }
    void refreshMolinkStatus()
    for (const slug of connectedSlugs.filter(isMolinkConnectionSlug)) {
      if (refreshedThisOpen.has(slug)) continue
      refreshedThisOpen.add(slug)
      void window.electronAPI.molinkRefreshModels(slug).catch(() => {})
    }
  }, [open, connectedSlugs])

  if (!status?.signedIn || status.groups.length === 0) return null
  const unconnected = status.groups.filter((g) => !connectedSlugs.includes(g.slug))
  if (unconnected.length === 0 && !error) return null

  const connect = async (group: string) => {
    setPending(group)
    setError(null)
    try {
      const result = await window.electronAPI.molinkConnectGroup(group)
      if (!result.defaultModel) {
        setError(t('molink.groups.empty'))
        return
      }
      onPicked(result.slug, result.defaultModel)
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err))
    } finally {
      setPending(null)
    }
  }

  return (
    <>
      <div className={MENU_GROUP_LABEL}>{t('molink.groups.add')}</div>
      {unconnected.map((group) => (
        <StyledDropdownMenuItem
          key={group.name}
          disabled={pending !== null}
          onSelect={(event) => {
            event.preventDefault()
            void connect(group.name)
          }}
          className="flex cursor-pointer items-center justify-between py-1.5"
        >
          <div className="flex-1 text-left">
            <div className="flex items-center gap-1.5 text-label font-medium">
              {pending === group.name ? <Spinner className="size-3.5" /> : <Plus className="size-3.5 text-tertiary" />}
              {group.name}
            </div>
            <div className="text-label-sm text-tertiary">
              {pending === group.name
                ? t('molink.groups.connecting')
                : [group.description !== group.name ? group.description : '', typeof group.ratio === 'number' ? t('molink.groups.ratio', { ratio: group.ratio }) : '']
                    .filter(Boolean)
                    .join(' · ')}
            </div>
          </div>
        </StyledDropdownMenuItem>
      ))}
      {error && <div className="px-2 py-1 text-label-sm text-destructive">{error}</div>}
    </>
  )
}
