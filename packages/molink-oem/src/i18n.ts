/**
 * MoLink language policy for the i18next detector.
 *
 * Upstream detects from `["localStorage", "navigator"]`. On Windows, Electron's
 * `navigator.languages` is the OS preferred-language list, e.g.
 * `zh-Hans-CN, en-US, ja, zh-TW`. i18next first looks for an exact supported
 * code across the WHOLE list, so plain `ja` wins over `zh-Hans-CN` (which only
 * matches `zh-Hans` in a later, script-level pass that never runs). Result:
 * Chinese Windows with a Japanese IME installed opens in Japanese, and the
 * detector caches it.
 *
 * MoLink policy: a language the user picked (cached in localStorage) wins;
 * otherwise the app opens in Simplified Chinese. The OS list is not consulted.
 */
import { DEFAULT_UI_LANGUAGE } from './brand.ts'

/** Maps any Chinese tag to the registry's Simplified/Traditional code. */
export function normalizeChineseTag(tag: string): string {
  if (/^zh([-_](hans|cn|sg|my))?([-_]|$)/i.test(tag) && !/^zh[-_](hant|tw|hk|mo)/i.test(tag)) return 'zh-Hans'
  return tag
}

/** Detection options replacing upstream's `["localStorage", "navigator"]`. */
/** Only a language the user picked (cached) is detected; first run falls back to DEFAULT_UI_LANGUAGE. */
export const MOLINK_DETECTION_ORDER = ['localStorage'] as const

/**
 * One-time cleanup for installs whose detector already cached `ja` from the
 * OS list before this fix. Only clears a `ja` that the user never chose
 * (marker missing), then sets the marker.
 */
export function repairCachedLanguage(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined): void {
  if (!storage) return
  const marker = 'molink.i18n.v1'
  if (storage.getItem(marker)) return
  const cached = storage.getItem('i18nextLng')
  if (cached && cached !== DEFAULT_UI_LANGUAGE && !storage.getItem('molink.i18n.userPicked')) {
    storage.removeItem('i18nextLng')
  }
  storage.setItem(marker, '1')
}

/** Call when the user picks a language in Appearance, so the repair never undoes it. */
export function markLanguageUserPicked(storage: Pick<Storage, 'setItem'> | undefined): void {
  storage?.setItem('molink.i18n.userPicked', '1')
}
