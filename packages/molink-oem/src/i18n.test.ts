import { describe, expect, test } from 'bun:test'
import i18next from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { MOLINK_DETECTION_ORDER, markLanguageUserPicked, normalizeChineseTag, repairCachedLanguage } from './i18n.ts'

class MemoryStorage {
  data = new Map<string, string>()
  getItem(k: string) { return this.data.get(k) ?? null }
  setItem(k: string, v: string) { this.data.set(k, v) }
  removeItem(k: string) { this.data.delete(k) }
}

const supported = ['en', 'es', 'zh-Hans', 'ja', 'hu', 'de', 'pl']

async function detect(languages: string[], storage: MemoryStorage, order: readonly string[], fallbackLng = 'zh-Hans') {
  const g = globalThis as Record<string, unknown>
  g.window = { localStorage: storage }
  g.localStorage = storage
  g.navigator = { languages, language: languages[0] }
  const detector = new LanguageDetector()
  const instance = i18next.createInstance()
  await instance.use(detector).init({
    resources: Object.fromEntries(supported.map((code) => [code, { translation: { hello: code } }])),
    fallbackLng,
    supportedLngs: supported,
    detection: { order: [...order], caches: ['localStorage'], lookupLocalStorage: 'i18nextLng' },
  })
  return instance.resolvedLanguage
}

const windowsChinese = ['zh-Hans-CN', 'en-US', 'ja', 'zh-TW', 'zh-SG']

describe('MoLink language policy', () => {
  test('reproduces the upstream bug: Chinese Windows with a Japanese IME opens in Japanese', async () => {
    expect(await detect(windowsChinese, new MemoryStorage(), ['localStorage', 'navigator'], 'en')).toBe('ja')
  })

  test('first run opens in Chinese whatever the OS list holds', async () => {
    expect(await detect(windowsChinese, new MemoryStorage(), MOLINK_DETECTION_ORDER)).toBe('zh-Hans')
    expect(await detect(['en-US'], new MemoryStorage(), MOLINK_DETECTION_ORDER)).toBe('zh-Hans')
  })

  test('a language the user picked wins', async () => {
    const storage = new MemoryStorage()
    storage.setItem('i18nextLng', 'en')
    expect(await detect(windowsChinese, storage, MOLINK_DETECTION_ORDER)).toBe('en')
  })

  test('repair clears a cached Japanese the user never chose, once', () => {
    const storage = new MemoryStorage()
    storage.setItem('i18nextLng', 'ja')
    repairCachedLanguage(storage)
    expect(storage.getItem('i18nextLng')).toBeNull()
    storage.setItem('i18nextLng', 'de')
    repairCachedLanguage(storage)
    expect(storage.getItem('i18nextLng')).toBe('de')
  })

  test('repair keeps a language the user picked', () => {
    const storage = new MemoryStorage()
    storage.setItem('i18nextLng', 'en')
    markLanguageUserPicked(storage)
    repairCachedLanguage(storage)
    expect(storage.getItem('i18nextLng')).toBe('en')
  })

  test('normalizes Chinese tags', () => {
    expect(['zh', 'zh-CN', 'zh-Hans-CN', 'zh_CN', 'zh-SG'].map(normalizeChineseTag)).toEqual(Array(5).fill('zh-Hans'))
    expect(normalizeChineseTag('zh-TW')).toBe('zh-TW')
    expect(normalizeChineseTag('ja')).toBe('ja')
  })
})
