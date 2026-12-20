import { expect, test } from 'bun:test'
import { completeSimple } from '@earendil-works/pi-ai/compat'
import { MOLINK_API_BASE_URL } from '../../../molink-oem/src/brand.ts'
import { buildCustomEndpointModelDef } from '../custom-endpoint-models.ts'
import { molinkReasoningOverrides, restoreMolinkThinking } from './reasoning.ts'

const id = 'gpt-6.3-astra'
const api = 'openai-completions'

test('only supported MoLink chat completions receive overrides', () => {
  expect(molinkReasoningOverrides(MOLINK_API_BASE_URL + '/', api, id).reasoning).toBe(true)
  expect(molinkReasoningOverrides(MOLINK_API_BASE_URL + '/other', api, id)).toEqual({})
  expect(molinkReasoningOverrides(MOLINK_API_BASE_URL, 'anthropic-messages', id)).toEqual({})
  expect(molinkReasoningOverrides(MOLINK_API_BASE_URL, api, 'gpt-4o')).toEqual({})
})

test('Pi sends selected effort and omits it on default and non-reasoning models', async () => {
  for (const level of ['off', 'low', 'medium', 'high', 'xhigh', 'max'] as const) {
    for (const modelId of [id, 'gpt-4o']) {
      const model = {
        ...buildCustomEndpointModelDef(modelId, {}, {}, api),
        ...molinkReasoningOverrides(MOLINK_API_BASE_URL, api, modelId),
        api, provider: 'custom-endpoint', baseUrl: 'http://127.0.0.1:1/v1',
      }
      let payload: unknown
      await completeSimple(model, { messages: [{ role: 'user', content: 'test', timestamp: 0 }] }, {
        reasoning: level === 'off' ? undefined : level,
        apiKey: 'dummy',
        onPayload(body) {
          payload = body
          throw new Error('stop before transport')
        },
      })
      expect(payload).toMatchObject({ model: modelId })
      if (level === 'off' || modelId !== id) expect(payload).not.toHaveProperty('reasoning_effort')
      else expect(payload).toHaveProperty('reasoning_effort', level)
    }
  }
})

test('switching back to a MoLink model restores the composer choice only there', () => {
  const changes: string[] = []
  const session = {
    model: {
      ...buildCustomEndpointModelDef(id, {}, {}, api),
      ...molinkReasoningOverrides(MOLINK_API_BASE_URL, api, id),
      provider: 'custom-endpoint', api, id, baseUrl: MOLINK_API_BASE_URL,
    },
    thinkingLevel: 'off' as const,
    setThinkingLevel(level: string) { changes.push(level) },
  }
  restoreMolinkThinking(session, 'max')
  restoreMolinkThinking(session, 'off')
  session.model.id = 'gpt-4o'
  restoreMolinkThinking(session, 'high')
  session.model.id = id
  session.model.baseUrl = 'https://example.org/v1'
  restoreMolinkThinking(session, 'medium')
  expect(changes).toEqual(['max'])
})
