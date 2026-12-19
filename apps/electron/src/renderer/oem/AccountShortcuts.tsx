import { createContext, useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Globe, Megaphone, Monitor, Moon, Settings, Sun, type LucideIcon } from 'lucide-react'
import { LANGUAGES, type LanguageCode } from '@craft-agent/shared/i18n'
import { markLanguageUserPicked } from '@molink/oem/i18n'
import { useTheme, type ThemeMode } from '@/context/ThemeContext'
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu'

export const AccountInSidebar = createContext(false)
export const accountNavId = 'nav:molink-account'
export interface AccountActions {
  settings: () => void
  settingsShortcut: string | null
  announcements: () => void
  unread: boolean
}

const row = 'flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-label hover:bg-fill-hover focus-visible:bg-fill-hover focus-visible:outline-hidden data-[state=open]:bg-fill-hover'

function Choice<T extends string>({ title, icon: Icon, value, options, onChange, stacked }: {
  title: string
  icon: LucideIcon
  stacked: boolean
  value: T
  options: { value: T, label: string, icon?: LucideIcon }[]
  onChange: (value: T) => void
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className={row}>
          <Icon className="size-4 shrink-0 text-secondary" aria-hidden />
          <span className="flex-1">{title}</span>
          <span className="truncate text-secondary">{options.find(item => item.value === value)?.label}</span>
          <ChevronRight className="size-3.5 shrink-0 text-secondary" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={stacked ? 'bottom' : 'right'} align={stacked ? 'end' : 'start'}
        sideOffset={stacked ? 4 : 10} collisionPadding={8}
        aria-label={title} className="min-w-36">
        <DropdownMenuRadioGroup value={value} onValueChange={next => {
          const item = options.find(candidate => candidate.value === next)
          if (item && next !== value) onChange(item.value)
        }}>
          {options.map(({ value, label, icon: ItemIcon }) => (
            <DropdownMenuRadioItem key={value} value={value} className="min-h-8">
              {ItemIcon && <ItemIcon className="size-3.5 text-secondary" aria-hidden />}
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AccountShortcuts({ actions, close }: { actions: AccountActions, close: () => void }) {
  const { t, i18n } = useTranslation()
  const { mode, setMode } = useTheme()
  const [languageError, setLanguageError] = useState(false)
  // Allow room for the 18rem account card, a 9rem flyout and the window insets.
  const [narrow] = useState(() => window.matchMedia('(max-width: 30rem)'))
  const [stacked, setStacked] = useState(narrow.matches)
  useEffect(() => {
    const update = () => setStacked(narrow.matches)
    narrow.addEventListener('change', update)
    return () => narrow.removeEventListener('change', update)
  }, [narrow])
  const language = (i18n.resolvedLanguage ?? i18n.language) as LanguageCode
  const languages = Object.entries(LANGUAGES).map(([value, config]) => ({
    value: value as LanguageCode, label: config.nativeName,
  }))
  const modes = [
    { value: 'dark', label: t('settings.appearance.dark'), icon: Moon },
    { value: 'light', label: t('settings.appearance.light'), icon: Sun },
    { value: 'system', label: t('molink.menu.system'), icon: Monitor },
  ] satisfies { value: ThemeMode, label: string, icon: LucideIcon }[]

  async function changeLanguage(next: LanguageCode) {
    setLanguageError(false)
    try {
      markLanguageUserPicked(window.localStorage)
      await i18n.changeLanguage(next)
      await window.electronAPI.changeLanguage?.(next)
    } catch {
      setLanguageError(true)
    }
  }

  return (
    <div className="border-t border-separator py-1">
      <button type="button" className={row} onClick={() => { close(); actions.announcements() }}>
        <Megaphone className="size-4 text-secondary" aria-hidden />
        <span className="flex-1">{t('molink.menu.announcements')}</span>
        {actions.unread && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-label-sm text-accent">{t('molink.menu.unread')}</span>}
      </button>
      <Choice title={t('settings.appearance.language')} icon={Globe} value={language}
        options={languages} onChange={changeLanguage} stacked={stacked} />
      {languageError && <p role="alert" className="px-2.5 text-label-sm text-destructive">{t('molink.menu.languageError')}</p>}
      <Choice title={t('molink.menu.theme')} icon={mode === 'system' ? Monitor : mode === 'dark' ? Moon : Sun}
        value={mode} options={modes} onChange={setMode} stacked={stacked} />
      <button type="button" className={row} onClick={() => { close(); actions.settings() }}>
        <Settings className="size-4 text-secondary" aria-hidden />
        <span className="flex-1">{t('sidebar.settings')}</span>
        {actions.settingsShortcut && <kbd className="font-sans text-label-sm text-secondary">{actions.settingsShortcut}</kbd>}
      </button>
    </div>
  )
}

// Keep installed presets and workspace overrides reachable without exposing
// an entire theme gallery in the normal three-mode appearance settings.
export function AdvancedColors({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 rounded text-label text-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent">
        <ChevronRight className={open ? 'size-3.5 rotate-90' : 'size-3.5'} aria-hidden />
        {t('molink.menu.advancedColors')}
      </button>
      {open && <div className="mt-4 space-y-6">{children}</div>}
    </div>
  )
}
