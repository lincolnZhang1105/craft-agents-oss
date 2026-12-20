import { readFileSync } from 'node:fs'
import { expect, test } from 'bun:test'
import { LOCALE_REGISTRY } from '../../packages/shared/src/i18n/registry'
import { setupI18n } from '../../packages/shared/src/i18n/setupI18n'
import { generateCallbackPage } from '../../packages/shared/src/auth/callback-page'
import { PRODUCT_NAME } from '../../packages/molink-oem/src/brand'

const ui = setupI18n()

for (const [lng, { messages }] of Object.entries(LOCALE_REGISTRY)) {
  test(`product names in ${lng} are MoLink, without rewriting user data`, () => {
    const t = ui.getFixedT(lng)
    expect(t('chat.newChatSubtitle')).toContain(PRODUCT_NAME)
    expect(t('menu.craftMenu')).toContain('MoLink')
    expect(t('onboarding.apiSetup.craftAgentsBackend')).toBe('MoLink')
    expect(t('hints.reviewGitHubPRs')).toContain('{source:Craft}')
    for (const [key, original] of Object.entries(messages)) {
      const value = ui.getResource(lng, 'translation', key)
      expect(value).not.toContain('Craft Agent')
      expect(value.match(/{{.*?}}/g)).toEqual(original.match(/{{.*?}}/g))
    }
  })
}
test('runtime interpolation is not branded', () => {
  expect(ui.t('test.brand', { defaultValue: '{{name}}', name: 'Craft Agents' })).toBe('Craft Agents')
})

test('OAuth return page names the app the user will return to', () => {
  const page = generateCallbackPage({ title: 'Connected', isSuccess: true, deeplinkUrl: 'molink-workbench://auth' })
  expect(page).toContain('<title>MoLink Agent - Connected</title>')
  expect(page).toContain('href="molink-workbench://auth" class="return-link">MoLink Agent</a>')
  expect(page).not.toContain('Craft Agent')
})

test('Agent packaging preserves the existing install and update identity', () => {
  expect(PRODUCT_NAME).toBe('MoLink Agent')
  const root = new URL('../../', import.meta.url)
  const builder = readFileSync(new URL('apps/electron/electron-builder.yml', root), 'utf8').replaceAll('\r', '')
  for (const key of ['productName', 'shortcutName', 'uninstallDisplayName']) {
    expect(builder).toContain(key + ': ' + PRODUCT_NAME + '\n')
  }
  expect(builder).toContain('appId: com.getmolinkapi.workbench')
  expect(builder).toContain('url: https://getmolinkapi.com/downloads/workbench')
  const launcher = readFileSync(new URL('oem/windows-startup/Startup.cs', root), 'utf8')
  expect(launcher).toContain('App = "' + PRODUCT_NAME + '.exe"')
})
