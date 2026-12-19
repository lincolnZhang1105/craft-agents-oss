import { describe, expect, it } from 'bun:test'
import { MOLINK_MESSAGES } from './i18n.ts'

describe('update banner copy', () => {
  for (const locale of ['zh-Hans', 'en']) {
    it(`${locale} has the four update banner strings`, () => {
      const messages = MOLINK_MESSAGES[locale]
      for (const key of ['molink.update.available', 'molink.update.downloading', 'molink.update.ready', 'molink.update.restart']) {
        expect(messages?.[key], key).toBeTruthy()
      }
    })
  }

  it('names the version in the ready line', () => {
    expect(MOLINK_MESSAGES['zh-Hans']?.['molink.update.ready']).toContain('{{version}}')
    expect(MOLINK_MESSAGES.en?.['molink.update.downloading']).toContain('{{percent}}')
  })
})
