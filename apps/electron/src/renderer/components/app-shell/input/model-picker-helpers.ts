import {
  isLocalConnection,
  type LlmConnection,
} from '@config/llm-connections'
import { isMolinkConnectionSlug } from '@molink/oem/account' // OEM

/** OEM: heading of the MoLink group bucket in the model switcher. */
export const MOLINK_GROUP_HEADING = 'MoLink 分组'

/**
 * Format token count for display (e.g., 1500 -> "1.5k", 200000 -> "200k").
 * Shared by the desktop model dropdown and the compact (drawer) model picker.
 */
export function formatTokenCount(tokens: number): string {
  if (tokens >= 1000000) {
    return `${(tokens / 1000000).toFixed(1)}M`
  }
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(tokens >= 10000 ? 0 : 1)}k`
  }
  return tokens.toString()
}

/**
 * Strip the "pi/" prefix from model IDs/display names so the user sees a
 * provider-agnostic label in the picker (e.g., "pi/claude-opus" → "claude-opus").
 */
export function stripPiPrefixForDisplay(value: string): string {
  return value.startsWith('pi/') ? value.slice(3) : value
}

export type ConnectionGroup = [groupName: string, connections: LlmConnection[]]

/**
 * Group connections by provider type for hierarchical picker rendering.
 * Each provider section can contain multiple connections (API Key, OAuth, …).
 * Order is significant for UI: MoLink groups, Anthropic, Local, Other.
 * Empty groups are dropped.
 */
export function groupConnectionsByProvider<T extends LlmConnection>(
  connections: readonly T[],
): Array<[string, T[]]> {
  // OEM: MoLink groups (connections `molink-<group>`) come first, under their own heading;
  // other Pi connections keep upstream's backend bucket, renamed "Other".
  const groups: Record<string, T[]> = {
    [MOLINK_GROUP_HEADING]: [],
    'Anthropic': [],
    'Local': [],
    'Other': [],
  }
  for (const conn of connections) {
    const provider = conn.providerType || 'anthropic'
    if (isMolinkConnectionSlug(conn.slug)) {
      groups[MOLINK_GROUP_HEADING].push(conn)
    } else if (provider === 'anthropic') {
      groups['Anthropic'].push(conn)
    } else if (provider === 'pi_compat' && isLocalConnection(conn)) {
      groups['Local'].push(conn)
    } else if (provider === 'pi' || provider === 'pi_compat') {
      groups['Other'].push(conn)
    }
  }
  return Object.entries(groups).filter(([, conns]) => conns.length > 0)
}
