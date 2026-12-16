/**
 * Built-in "MoLink 出图" source wiring (OEM, server-core side).
 *
 * ensureMolinkImageSource(rootPath)
 *   Seeds sources/molink-image/ (config, guide, permissions) into a workspace
 *   and adds it to the workspace's default sources once. Rewrites the launch
 *   paths when the app moved; never re-creates the source after the user
 *   deleted it, and never re-enables it after the user removed it from the
 *   defaults.
 *
 * applyMolinkImageEnv(mcpServers, sessionPath)
 *   Called right after the session's servers are built: injects the MoLink
 *   key of the session's group (never stored in the source folder), the base
 *   URL and the session folder into the image server's env.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { getLlmConnection, getDefaultLlmConnection, getLlmConnections } from '@craft-agent/shared/config'
import { getCredentialManager } from '@craft-agent/shared/credentials'
import { readSessionHeader } from '@craft-agent/shared/sessions'
import { getSourcePath, loadSourceConfig, saveSourceConfig, type FolderSourceConfig } from '@craft-agent/shared/sources'
import { saveSourcePermissions } from '@craft-agent/shared/agent'
import { getBundledAssetsDir } from '@craft-agent/shared/utils'
import { loadWorkspaceConfig, saveWorkspaceConfig } from '@craft-agent/shared/workspaces'
import { isMolinkConnectionSlug } from '@molink/oem/account'
import { MOLINK_API_BASE_URL } from '@molink/oem/brand'
import {
  IMAGE_SOURCE_GUIDE,
  IMAGE_SOURCE_PERMISSIONS,
  MOLINK_IMAGE_SOURCE_SLUG,
  buildImageEnv,
  buildImageSourceConfig,
  launchChanged,
  needsReseed,
  type ImageSourceLaunch,
} from '@molink/oem/image-source'

type SeededConfig = FolderSourceConfig & { molinkSeedVersion?: number }
type WorkspaceWithSeed = NonNullable<ReturnType<typeof loadWorkspaceConfig>> & { molinkImageSeeded?: boolean }

/** Bun bundled with the app; Electron-as-Node when it is missing; PATH bun in dev. */
export function resolveImageServerLaunch(): (ImageSourceLaunch & { env?: Record<string, string> }) | null {
  const oemDir = getBundledAssetsDir('oem')
  if (!oemDir) return null
  const serverScript = join(oemDir, 'mcp', 'molink-image', 'server.mjs')
  if (!existsSync(serverScript)) return null
  const bun = process.env.CRAFT_BUN
  if (bun && existsSync(bun)) return { command: bun, serverScript }
  if (process.versions.electron) return { command: process.execPath, serverScript, env: { ELECTRON_RUN_AS_NODE: '1' } }
  return { command: 'bun', serverScript }
}

export function ensureMolinkImageSource(rootPath: string): void {
  const launch = resolveImageServerLaunch()
  const workspace = loadWorkspaceConfig(rootPath) as WorkspaceWithSeed | null
  if (!launch || !workspace) return

  const existing = loadSourceConfig(rootPath, MOLINK_IMAGE_SOURCE_SLUG) as SeededConfig | null
  // Seeded before and gone now: the user deleted it.
  if (!existing && workspace.molinkImageSeeded) return

  if (needsReseed(existing) || launchChanged(existing, launch)) {
    const fresh = buildImageSourceConfig(launch)
    const config: SeededConfig = {
      ...fresh,
      mcp: { ...fresh.mcp, ...(launch.env ? { env: launch.env } : {}) },
      // Keep the user's on/off choice and the original id across reseeds.
      ...(existing ? { id: existing.id, enabled: existing.enabled, createdAt: existing.createdAt } : {}),
    }
    saveSourceConfig(rootPath, config)
    const dir = getSourcePath(rootPath, MOLINK_IMAGE_SOURCE_SLUG)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'guide.md'), IMAGE_SOURCE_GUIDE, 'utf-8')
    saveSourcePermissions(rootPath, MOLINK_IMAGE_SOURCE_SLUG, IMAGE_SOURCE_PERMISSIONS)
  }

  if (!workspace.molinkImageSeeded) {
    const defaults = workspace.defaults ?? {}
    const slugs = defaults.enabledSourceSlugs ?? []
    saveWorkspaceConfig(rootPath, {
      ...workspace,
      molinkImageSeeded: true,
      defaults: { ...defaults, enabledSourceSlugs: slugs.includes(MOLINK_IMAGE_SOURCE_SLUG) ? slugs : [...slugs, MOLINK_IMAGE_SOURCE_SLUG] },
    } as WorkspaceWithSeed)
  }
}

function sessionConnectionSlug(sessionPath?: string): string | null {
  if (sessionPath) {
    const file = join(sessionPath, 'session.jsonl')
    const slug = existsSync(file) ? readSessionHeader(file)?.llmConnection : undefined
    if (slug && isMolinkConnectionSlug(slug) && getLlmConnection(slug)) return slug
  }
  const fallback = getDefaultLlmConnection()
  if (fallback && isMolinkConnectionSlug(fallback)) return fallback
  return getLlmConnections().find((c) => isMolinkConnectionSlug(c.slug))?.slug ?? null
}

/**
 * The key image calls should use. The session's own group is tried first, then
 * every other connected MoLink group: a chat group often has no image channel,
 * and the user should not have to switch groups to draw inside a conversation.
 * Groups are ordered with the session's own group last, so a group that can
 * draw wins over the one the chat happens to be on.
 */
export async function resolveImageKey(sessionPath?: string): Promise<{ key: string; baseUrl: string } | null> {
  const own = sessionConnectionSlug(sessionPath)
  const slugs = getLlmConnections().map((c) => c.slug).filter(isMolinkConnectionSlug)
  const ordered = [...slugs.filter((s) => s !== own), ...(own ? [own] : [])]
  const credentials = getCredentialManager()
  for (const slug of ordered) {
    const key = await credentials.getLlmApiKey(slug).catch(() => null)
    if (!key) continue
    return { key, baseUrl: getLlmConnection(slug)?.baseUrl || MOLINK_API_BASE_URL }
  }
  return null
}

interface StdioLike {
  type?: string
  env?: Record<string, string>
}

export async function applyMolinkImageEnv(mcpServers: Record<string, unknown>, sessionPath?: string): Promise<void> {
  const server = mcpServers[MOLINK_IMAGE_SOURCE_SLUG] as StdioLike | undefined
  if (!server || server.type !== 'stdio') return
  const resolved = await resolveImageKey(sessionPath)
  server.env = {
    ...(server.env ?? {}),
    ...buildImageEnv({ baseUrl: resolved?.baseUrl || MOLINK_API_BASE_URL, key: resolved?.key ?? null, sessionDir: sessionPath }),
  }
}

/** For tests. */
export function readSeededConfig(rootPath: string): SeededConfig | null {
  const path = join(getSourcePath(rootPath, MOLINK_IMAGE_SOURCE_SLUG), 'config.json')
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf-8')) as SeededConfig) : null
}
