/**
 * Built-in "MoLink 出图" source (OEM).
 *
 * A stdio MCP source seeded into every workspace and enabled for new sessions.
 * The server script ships in apps/electron/resources/oem/mcp/molink-image/ and
 * runs on the app's bundled Bun. The MoLink key is never written to the source
 * folder: server-core injects it into the subprocess env when it builds the
 * session's servers (see server-core/src/oem/molink-image-source.ts).
 *
 * This module only holds the pure parts (ids, file contents, env shape) so it
 * can be unit-tested without Craft's storage.
 */

export const MOLINK_IMAGE_SOURCE_SLUG = 'molink-image'

/** Bumped when the seeded files change; older seeds are rewritten. */
export const MOLINK_IMAGE_SOURCE_VERSION = 2

/** gpt-image at high quality can take 1–2 minutes; the MCP SDK default is 60 s. */
export const MOLINK_IMAGE_TOOL_TIMEOUT_MS = 180_000

/** Env names the server reads. Not OPENAI_API_KEY: Craft strips that from MCP subprocesses. */
export const MOLINK_IMAGE_ENV = {
  baseUrl: 'MOLINK_IMAGE_BASE_URL',
  key: 'MOLINK_IMAGE_KEY',
  sessionDir: 'CRAFT_SESSION_DIR',
  timeout: 'MOLINK_IMAGE_TIMEOUT_MS',
} as const

export interface ImageSourceLaunch {
  /** Absolute path of the Bun binary (or "bun" in dev). */
  command: string
  /** Absolute path of server.mjs. */
  serverScript: string
}

export function buildImageSourceConfig(launch: ImageSourceLaunch, now = Date.now()) {
  return {
    id: `${MOLINK_IMAGE_SOURCE_SLUG}_builtin`,
    name: 'MoLink 出图',
    slug: MOLINK_IMAGE_SOURCE_SLUG,
    enabled: true,
    provider: 'molink',
    type: 'mcp' as const,
    mcp: {
      transport: 'stdio' as const,
      command: launch.command,
      args: [launch.serverScript],
      authType: 'none' as const,
    },
    icon: '🎨',
    tagline: '用 MoLink 生成和修改图片（gpt-image、Gemini 等出图模型）',
    isAuthenticated: true,
    connectionStatus: 'connected' as const,
    molinkSeedVersion: MOLINK_IMAGE_SOURCE_VERSION,
    createdAt: now,
    updatedAt: now,
  }
}

/** Generating and editing images spend balance but change nothing local: allow them in Explore/Ask. */
export const IMAGE_SOURCE_PERMISSIONS = {
  version: '2026-12-08',
  allowedMcpPatterns: [
    { pattern: 'generate_image', comment: 'MoLink 出图：生成图片' },
    { pattern: 'edit_image', comment: 'MoLink 出图：修改图片' },
    { pattern: 'list_image_models', comment: 'MoLink 出图：列出出图模型' },
  ],
}

export const IMAGE_SOURCE_GUIDE = `# MoLink 出图

用 MoLink 的出图模型生成或修改图片，费用从 MoLink 余额扣除。出图和当前对话用的分组无关：用户在这个对话里做其他任务时，直接出图即可，不需要让用户切换分组或切换 API。

## Scope

- 用户说"画一张…""生成一张图""做个海报/头像/插画""补全照片"时，调用 \`generate_image\`。
- 用户说"把这张图改成…""换个背景""改成某种风格"时，调用 \`edit_image\`，\`image_paths\` 填附件的 [Stored at: …] 路径或之前生成图片的 [Image saved: …] 路径。
- 用户问有哪些出图模型时，调用 \`list_image_models\`。

## Guidelines

- prompt 要具体：主体、风格、构图、光线、文字内容。
- 工具返回后，必须用 \`image-preview\` 代码块展示图片，src 用返回的 [Image saved: …] 绝对路径；多张图用 items 数组。
- 不要把图片的 base64 或下载链接贴给用户。
- 出图失败时，把工具给出的原因原样告诉用户（余额不足、超时、未登录等），然后继续做对话里的其他任务。不要建议用户切换分组或更换 API。
`

/** True when the seeded config on disk is ours and older than this build. */
export function needsReseed(existing: { molinkSeedVersion?: unknown } | null): boolean {
  if (!existing) return true
  const version = typeof existing.molinkSeedVersion === 'number' ? existing.molinkSeedVersion : 0
  return version < MOLINK_IMAGE_SOURCE_VERSION
}

/** True when the bundled paths moved (app reinstalled elsewhere, dev vs packaged). */
export function launchChanged(existing: { mcp?: { command?: string; args?: string[] } } | null, launch: ImageSourceLaunch): boolean {
  if (!existing?.mcp) return true
  return existing.mcp.command !== launch.command || existing.mcp.args?.[0] !== launch.serverScript
}

export function buildImageEnv(input: { baseUrl: string; key: string | null; sessionDir?: string }): Record<string, string> {
  const env: Record<string, string> = {
    [MOLINK_IMAGE_ENV.baseUrl]: input.baseUrl,
    [MOLINK_IMAGE_ENV.timeout]: String(MOLINK_IMAGE_TOOL_TIMEOUT_MS - 10_000),
  }
  if (input.key) env[MOLINK_IMAGE_ENV.key] = input.key
  if (input.sessionDir) env[MOLINK_IMAGE_ENV.sessionDir] = input.sessionDir
  return env
}
