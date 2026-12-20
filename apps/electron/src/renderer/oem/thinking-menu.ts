import { THINKING_LEVELS } from '@craft-agent/shared/agent/thinking-levels'
import { isMolinkConnectionSlug } from '@molink/oem/account'
import { supportsMolinkReasoning } from '@molink/oem/reasoning'

// Older MoLink connections persisted supportsThinking: false for every ID.
export function molinkThinkingDisabled(slug: string | undefined, id: string, disabled: boolean): boolean {
  return slug && isMolinkConnectionSlug(slug) ? !supportsMolinkReasoning(id) : disabled
}

const levels = THINKING_LEVELS.map(level => {
  if (level.id === 'off') {
    return { ...level, nameKey: 'molink.thinking.default', descriptionKey: 'molink.thinking.defaultDesc' }
  }
  if (level.id === 'xhigh') return { ...level, descriptionKey: 'molink.thinking.xhighDesc' }
  return level
})

export function molinkThinkingLevels(slug?: string) {
  return slug && isMolinkConnectionSlug(slug) ? levels : undefined
}
