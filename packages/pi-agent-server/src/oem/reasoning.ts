import type { AgentSession } from '@earendil-works/pi-coding-agent'
import { MOLINK_API_BASE_URL } from '../../../molink-oem/src/brand.ts'
import { supportsMolinkReasoning } from '../../../molink-oem/src/reasoning.ts'

export function isMolinkEndpoint(baseUrl?: string, api?: string): boolean {
  return api === 'openai-completions' && baseUrl?.trim().replace(/\/+$/, '') === MOLINK_API_BASE_URL
}

export function molinkReasoningOverrides(baseUrl: string, api: string, id: string) {
  if (!isMolinkEndpoint(baseUrl, api) || !supportsMolinkReasoning(id)) return {}

  // Pi otherwise clamps xhigh and max to high. Leave off unmapped so the
  // relay receives no reasoning_effort parameter for the model default.
  return { reasoning: true, thinkingLevelMap: { xhigh: 'xhigh', max: 'max' } }
}

// Pi may restore a per-model preference or clamp to off after switching to
// a non-reasoning model. Keep the composer's session choice authoritative.
export function restoreMolinkThinking(
  session: Pick<AgentSession, 'model' | 'thinkingLevel' | 'setThinkingLevel'>,
  level?: typeof session.thinkingLevel,
) {
  const model = session.model
  if (!level || session.thinkingLevel === level || model?.provider !== 'custom-endpoint') return
  if (molinkReasoningOverrides(model.baseUrl, model.api, model.id).reasoning) {
    session.setThinkingLevel(level)
  }
}
