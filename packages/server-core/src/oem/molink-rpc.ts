/**
 * MoLink OEM RPC handlers (server-core side).
 *
 * Implements `MolinkHost` on top of Craft's config storage and credential
 * vault, and exposes the MoLink account flow to the renderer:
 *   molink:getStatus      → MolinkStatus (balance, groups, connected flags)
 *   molink:startLogin     → opens the browser, waits for the loopback callback
 *   molink:cancelLogin
 *   molink:signInWithToken(token) → paste fallback
 *   molink:signOut
 *   molink:connectGroup(group)    → creates/reuses the hidden key, syncs models
 *   molink:refreshModels(slug)
 *
 * Registered from handlers/rpc/index.ts (one `// OEM:` line).
 */
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import {
  addLlmConnection,
  deleteLlmConnection,
  getDefaultLlmConnection,
  getLlmConnection,
  getLlmConnections,
  setDefaultLlmConnection,
  updateLlmConnection,
  type LlmConnection,
} from '@craft-agent/shared/config'
import { loadStoredConfig, saveConfig } from '@craft-agent/shared/config/storage'
import { getCredentialManager } from '@craft-agent/shared/credentials'
import { MolinkAccountService, isMolinkConnectionSlug, type MolinkConnectionSpec, type MolinkHost, type MolinkProfile } from '@molink/oem/account'
import { startBrowserLogin } from '@molink/oem/login'
import { LoginCoordinator } from '@molink/oem/login-coordinator'
import { CLIENT_OPEN_EXTERNAL } from '@craft-agent/server-core/transport'
import type { RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handlers/handler-deps'
import { getWorkspaces } from '@craft-agent/shared/config'
import { ensureMolinkImageSource } from './molink-image-source'

export const MOLINK_HANDLED_CHANNELS = [
  RPC_CHANNELS.molink.GET_STATUS,
  RPC_CHANNELS.molink.CHECKIN,
  RPC_CHANNELS.molink.START_LOGIN,
  RPC_CHANNELS.molink.WAIT_LOGIN,
  RPC_CHANNELS.molink.CANCEL_LOGIN,
  RPC_CHANNELS.molink.SIGN_IN_WITH_TOKEN,
  RPC_CHANNELS.molink.SIGN_OUT,
  RPC_CHANNELS.molink.CONNECT_GROUP,
  RPC_CHANNELS.molink.REFRESH_MODELS,
] as const

type ConfigWithMolink = NonNullable<ReturnType<typeof loadStoredConfig>> & { molinkProfile?: MolinkProfile | null }

function toConnection(spec: MolinkConnectionSpec): LlmConnection {
  return {
    slug: spec.slug,
    name: spec.name,
    providerType: 'pi_compat',
    authType: 'api_key_with_endpoint',
    baseUrl: spec.baseUrl,
    piAuthProvider: 'openai',
    customEndpoint: { api: 'openai-completions', maxTokens: 32_000 },
    models: spec.models,
    defaultModel: spec.defaultModel,
    modelSelectionMode: 'automaticallySyncedFromProvider',
    midStreamBehavior: 'queue',
    createdAt: Date.now(),
  }
}

export function createMolinkHost(deps: HandlerDeps, notify: () => void): MolinkHost {
  const credentials = () => getCredentialManager()
  return {
    getSecret: (slot) => credentials().getLlmApiKey(slot),
    setSecret: (slot, value) => credentials().setLlmApiKey(slot, value),
    deleteSecret: async (slot) => {
      await credentials().deleteLlmApiKey(slot)
    },
    listConnectionSlugs: () => getLlmConnections().map((c) => c.slug),
    upsertConnection: async (spec, apiKey) => {
      await credentials().setLlmApiKey(spec.slug, apiKey)
      const connection = toConnection(spec)
      if (getLlmConnection(spec.slug)) {
        const { slug: _slug, createdAt: _createdAt, ...updates } = connection
        updateLlmConnection(spec.slug, updates)
        await deps.sessionManager.refreshConnectionRuntime(spec.slug).catch(() => {})
      } else {
        addLlmConnection(connection)
      }
    },
    setConnectionModels: async (slug, models, defaultModel) => {
      updateLlmConnection(slug, { models, defaultModel })
      await deps.sessionManager.refreshConnectionRuntime(slug).catch(() => {})
    },
    deleteConnection: async (slug) => {
      deleteLlmConnection(slug)
      await credentials().deleteLlmCredentials(slug).catch(() => {})
    },
    setDefaultConnection: (slug) => {
      setDefaultLlmConnection(slug)
    },
    getDefaultConnection: () => getDefaultLlmConnection(),
    saveProfile: (profile) => {
      const config = loadStoredConfig() as ConfigWithMolink | null
      if (!config) return
      config.molinkProfile = profile
      saveConfig(config)
    },
    loadProfile: () => (loadStoredConfig() as ConfigWithMolink | null)?.molinkProfile ?? null,
    notifyChanged: notify,
  }
}

export function registerMolinkHandlers(server: RpcServer, deps: HandlerDeps): void {
  const notify = () => server.push(RPC_CHANNELS.llmConnections.CHANGED, { to: 'all' })
  const service = new MolinkAccountService(createMolinkHost(deps, notify))

  // Seed the built-in image source into existing workspaces (new ones are seeded on first session).
  for (const workspace of getWorkspaces()) {
    try {
      ensureMolinkImageSource(workspace.rootPath)
    } catch (error) {
      deps.platform.logger?.warn(`[molink] image source seed failed for ${workspace.rootPath}: ${error}`)
    }
  }

  server.handle(RPC_CHANNELS.molink.GET_STATUS, async () => service.status())
  server.handle(RPC_CHANNELS.molink.CHECKIN, async (_ctx, action: unknown, accountId: unknown, proof?: unknown) =>
    service.checkin(action, accountId, proof))

  // Login takes as long as the user needs in the browser, plus the first group's
  // key and model probes; every RPC call times out after 30 s. So start/signIn
  // return at once and the renderer long-polls WAIT_LOGIN.
  let openFor: string | null = null
  const login = new LoginCoordinator({
    startSession: () => startBrowserLogin(),
    openBrowser: async (url) => {
      if (!openFor) return
      await server.invokeClient(openFor, CLIENT_OPEN_EXTERNAL, url).catch((error) => {
        deps.platform.logger?.warn(`[molink] could not open the browser: ${error}`)
      })
    },
    signIn: (grant) => service.signIn(grant.accessToken, grant.expiresAt),
  })

  server.handle(RPC_CHANNELS.molink.START_LOGIN, async (ctx) => {
    openFor = ctx.clientId
    await login.start()
  })

  server.handle(RPC_CHANNELS.molink.WAIT_LOGIN, async () => login.wait())

  server.handle(RPC_CHANNELS.molink.CANCEL_LOGIN, async () => {
    login.cancel()
  })

  server.handle(RPC_CHANNELS.molink.SIGN_IN_WITH_TOKEN, async (_ctx, token: unknown) => {
    if (typeof token !== 'string' || !token.trim()) throw new Error('访问令牌不能为空')
    login.startWithToken(token)
  })

  server.handle(RPC_CHANNELS.molink.SIGN_OUT, async () => service.signOut())

  server.handle(RPC_CHANNELS.molink.CONNECT_GROUP, async (_ctx, group: unknown) => {
    if (typeof group !== 'string' || !group) throw new Error('分组不能为空')
    const spec = await service.connectGroup(group)
    return { slug: spec.slug, defaultModel: spec.defaultModel, models: spec.models.map((m) => m.id) }
  })

  server.handle(RPC_CHANNELS.molink.REFRESH_MODELS, async (_ctx, slug: unknown) => {
    if (typeof slug !== 'string' || !isMolinkConnectionSlug(slug)) return []
    return service.refreshGroupModels(slug)
  })
}
