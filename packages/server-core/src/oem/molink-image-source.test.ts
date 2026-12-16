import { describe, expect, it, beforeAll, afterAll } from 'bun:test'
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// Point bundled assets at a temp folder holding the image server before importing.
const root = mkdtempSync(join(tmpdir(), 'molink-image-src-'))
const assets = join(root, 'assets')
mkdirSync(join(assets, 'resources', 'oem', 'mcp', 'molink-image'), { recursive: true })
writeFileSync(join(assets, 'resources', 'oem', 'mcp', 'molink-image', 'server.mjs'), '// stub')
process.env.CRAFT_BUN = process.execPath
process.env.CRAFT_CONFIG_DIR = join(root, 'config')
mkdirSync(process.env.CRAFT_CONFIG_DIR, { recursive: true })
writeFileSync(
  join(process.env.CRAFT_CONFIG_DIR, 'config-defaults.json'),
  readFileSync(join(import.meta.dir, '..', '..', '..', '..', 'apps', 'electron', 'resources', 'config-defaults.json'), 'utf-8'),
)

const { setBundledAssetsRoot } = await import('@craft-agent/shared/utils')
const { createWorkspaceAtPath, loadWorkspaceConfig, saveWorkspaceConfig } = await import('@craft-agent/shared/workspaces')
const { ensureMolinkImageSource, readSeededConfig, applyMolinkImageEnv, resolveImageKey } = await import('./molink-image-source')
const { MOLINK_IMAGE_SOURCE_SLUG } = await import('@molink/oem/image-source')

setBundledAssetsRoot(assets)

afterAll(() => rmSync(root, { recursive: true, force: true }))

function newWorkspace(name: string) {
  const path = join(root, name)
  createWorkspaceAtPath(path, name)
  return path
}

describe('ensureMolinkImageSource', () => {
  it('seeds the source and enables it by default once', () => {
    const ws = newWorkspace('seed')
    ensureMolinkImageSource(ws)
    const config = readSeededConfig(ws)
    expect(config?.mcp?.transport).toBe('stdio')
    expect(config?.mcp?.command).toBe(process.execPath)
    expect(config?.mcp?.args?.[0]).toContain('server.mjs')
    expect(JSON.stringify(config)).not.toContain('MOLINK_IMAGE_KEY')
    expect(existsSync(join(ws, 'sources', MOLINK_IMAGE_SOURCE_SLUG, 'guide.md'))).toBe(true)
    expect(readFileSync(join(ws, 'sources', MOLINK_IMAGE_SOURCE_SLUG, 'permissions.json'), 'utf-8')).toContain('generate_image')
    expect(loadWorkspaceConfig(ws)?.defaults?.enabledSourceSlugs).toEqual([MOLINK_IMAGE_SOURCE_SLUG])
  })

  it('respects the user removing it from defaults or deleting it', () => {
    const ws = newWorkspace('respect')
    ensureMolinkImageSource(ws)
    const cfg = loadWorkspaceConfig(ws)!
    saveWorkspaceConfig(ws, { ...cfg, defaults: { ...cfg.defaults, enabledSourceSlugs: [] } })
    ensureMolinkImageSource(ws)
    expect(loadWorkspaceConfig(ws)?.defaults?.enabledSourceSlugs).toEqual([])

    rmSync(join(ws, 'sources', MOLINK_IMAGE_SOURCE_SLUG), { recursive: true })
    ensureMolinkImageSource(ws)
    expect(readSeededConfig(ws)).toBeNull()
  })

  it('rewrites the launch paths when the app moved, keeping enabled=false', () => {
    const ws = newWorkspace('moved')
    ensureMolinkImageSource(ws)
    const path = join(ws, 'sources', MOLINK_IMAGE_SOURCE_SLUG, 'config.json')
    const stale = { ...JSON.parse(readFileSync(path, 'utf-8')), enabled: false, mcp: { transport: 'stdio', command: '/old/bun', args: ['/old/server.mjs'], authType: 'none' } }
    writeFileSync(path, JSON.stringify(stale))
    ensureMolinkImageSource(ws)
    const config = readSeededConfig(ws)
    expect(config?.mcp?.command).toBe(process.execPath)
    expect(config?.enabled).toBe(false)
  })
})

describe('applyMolinkImageEnv', () => {
  it('fills base URL, timeout and session dir into the image server only', async () => {
    const servers: Record<string, any> = {
      [MOLINK_IMAGE_SOURCE_SLUG]: { type: 'stdio', command: 'bun', args: ['x'] },
      other: { type: 'stdio', command: 'x' },
    }
    await applyMolinkImageEnv(servers, join(root, 'no-session'))
    expect(servers[MOLINK_IMAGE_SOURCE_SLUG].env.MOLINK_IMAGE_BASE_URL).toMatch(/\/v1$/)
    expect(servers[MOLINK_IMAGE_SOURCE_SLUG].env.CRAFT_SESSION_DIR).toBe(join(root, 'no-session'))
    expect(servers[MOLINK_IMAGE_SOURCE_SLUG].env.MOLINK_IMAGE_TIMEOUT_MS).toBe('170000')
    expect(servers.other.env).toBeUndefined()
  })
})

describe('resolveImageKey', () => {
  function withConnections(connections: Array<{ slug: string; baseUrl: string }>, keys: Record<string, string>) {
    const configDir = process.env.CRAFT_CONFIG_DIR!
    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({
        workspaces: [{ id: 'w', name: 'w', rootPath: root }],
        activeWorkspaceId: 'w',
        llmConnections: connections.map((c) => ({ slug: c.slug, name: c.slug, providerType: 'pi_compat', authType: 'api_key_with_endpoint', baseUrl: c.baseUrl, createdAt: 1 })),
      }),
    )
    return keys
  }

  it('prefers a group other than the conversation\'s own, which usually cannot draw', async () => {
    const keys = withConnections(
      [{ slug: 'molink-chat', baseUrl: 'https://example.test/chat' }, { slug: 'molink-draw', baseUrl: 'https://example.test/draw' }],
      { 'molink-chat': 'sk-chat', 'molink-draw': 'sk-draw' },
    )
    const { getCredentialManager } = await import('@craft-agent/shared/credentials')
    const credentials = getCredentialManager()
    for (const [slug, key] of Object.entries(keys)) await credentials.setLlmApiKey(slug, key)

    const session = join(root, 'session')
    mkdirSync(session, { recursive: true })
    writeFileSync(join(session, 'session.jsonl'), JSON.stringify({ llmConnection: 'molink-chat' }) + '\n')

    const resolved = await resolveImageKey(session)
    expect(resolved?.key).toBe('sk-draw')
    expect(resolved?.baseUrl).toBe('https://example.test/draw')
  })

  it('falls back to the conversation\'s own group when it is the only one', async () => {
    withConnections([{ slug: 'molink-chat', baseUrl: 'https://example.test/chat' }], {})
    const session = join(root, 'session')
    const resolved = await resolveImageKey(session)
    expect(resolved?.key).toBe('sk-chat')
  })
})
