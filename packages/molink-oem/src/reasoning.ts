/**
 * /v1/models lists IDs only. Opt in to the relay's five effort values for
 * known families, excluding fixed-effort aliases and non-chat variants.
 * A group's server-side ceiling still applies.
 */
export function supportsMolinkReasoning(id: string): boolean {
  const name = id.replace(/^pi\//, '').replace(/-\d{4}-?\d{2}-?\d{2}$/, '')
  return /^gpt-(?:5\.6|6(?:\.\d+)?)-(?:astra|sol|terra|luna)$/i.test(name)
    || /^claude-(?:(?:opus|sonnet|haiku)-5(?:-5)?|opus-4-[78])$/i.test(name)
}
