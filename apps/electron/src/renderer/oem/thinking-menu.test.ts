import { expect, test } from 'bun:test'
import { toModelDefinitions } from '@molink/oem/account'
import { molinkThinkingDisabled, molinkThinkingLevels } from './thinking-menu'

test('MoLink groups use the same capability for old and newly synced models', () => {
  const id = 'gpt-6.3-astra'
  const models = toModelDefinitions([id, 'claude-opus-4-8', 'gpt-4o', 'gpt-6-astra-high', 'other'])
  expect(models.map(m => m.supportsThinking)).toEqual([true, true, false, false, false])
  expect(molinkThinkingDisabled('molink-default', id, true)).toBe(false)
  expect(molinkThinkingDisabled('molink-default', 'pi/' + id, true)).toBe(false)
  expect(molinkThinkingDisabled('molink-default', 'other', false)).toBe(true)
  expect(molinkThinkingDisabled('custom', id, true)).toBe(true)
  expect(molinkThinkingDisabled(undefined, 'other', false)).toBe(false)
})

test('only MoLink groups label off as provider default', () => {
  expect(molinkThinkingLevels('custom')).toBeUndefined()
  const levels = molinkThinkingLevels('molink-default')!
  expect(levels.map(l => l.id)).toEqual(['off', 'low', 'medium', 'high', 'xhigh', 'max'])
  expect(levels[0]?.nameKey).toBe('molink.thinking.default')
})
