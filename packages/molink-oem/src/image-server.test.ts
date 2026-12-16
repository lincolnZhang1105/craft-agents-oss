/**
 * Drives server.mjs over stdio against a fake MoLink relay:
 * gpt-image via /v1/images/*, Gemini via /v1/chat/completions.
 */
import { describe, expect, it, beforeAll, afterAll } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='
const SERVER = join(import.meta.dir, '..', '..', '..', 'apps', 'electron', 'resources', 'oem', 'mcp', 'molink-image', 'server.mjs')

let relay: ReturnType<typeof Bun.serve>
const seen: string[] = []
const dir = mkdtempSync(join(tmpdir(), 'molink-image-mcp-'))

beforeAll(() => {
  relay = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url)
      seen.push(`${req.method} ${url.pathname} ${req.headers.get('authorization')}`)
      if (url.pathname === '/v1/models') {
        return Response.json({ data: [{ id: 'gpt-4o' }, { id: 'gpt-image-2.6-flare' }, { id: 'gpt-image-1' }, { id: 'gemini-2.5-flash-image' }, { id: 'gemini-3.1-flash-image' }] })
      }
      if (url.pathname === '/v1/images/generations') {
        const body = await req.json()
        return Response.json({ data: Array.from({ length: body.n }, () => ({ b64_json: PNG })) })
      }
      if (url.pathname === '/v1/images/edits') {
        const form = await req.formData()
        if (!(form.get('image') instanceof Blob)) return new Response('no image', { status: 400 })
        return Response.json({ data: [{ b64_json: PNG }] })
      }
      if (url.pathname === '/v1/chat/completions') {
        const body = await req.json()
        if (body.model === 'gemini-2.5-flash-image') {
          return Response.json({ choices: [{ message: { content: '好的', images: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${PNG}` } }] } }] })
        }
        return Response.json({ error: { message: 'insufficient quota' } }, { status: 403 })
      }
      return new Response('nope', { status: 404 })
    },
  })
  mkdirSync(join(dir, 'attachments'), { recursive: true })
  writeFileSync(join(dir, 'attachments', 'cat.png'), Buffer.from(PNG, 'base64'))
  writeFileSync(join(dir, 'attachments', 'cat_thumb.png'), Buffer.from(PNG, 'base64'))
})

afterAll(() => {
  relay.stop(true)
  rmSync(dir, { recursive: true, force: true })
})

async function rpc(messages: object[], env: Record<string, string> = {}) {
  const proc = Bun.spawn([process.execPath, SERVER], {
    stdin: 'pipe',
    stdout: 'pipe',
    env: { ...process.env, MOLINK_IMAGE_BASE_URL: `http://127.0.0.1:${relay.port}/v1`, MOLINK_IMAGE_KEY: 'sk-test', CRAFT_SESSION_DIR: dir, ...env },
  })
  for (const m of messages) proc.stdin.write(JSON.stringify(m) + '\n')
  proc.stdin.flush()
  const reader = proc.stdout.getReader()
  const replies: any[] = []
  let buf = ''
  const want = messages.filter((m: any) => m.id !== undefined).length
  while (replies.length < want) {
    const { value, done } = await reader.read()
    if (done) break
    buf += new TextDecoder().decode(value)
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      replies.push(JSON.parse(buf.slice(0, i)))
      buf = buf.slice(i + 1)
    }
  }
  proc.kill()
  return replies
}

const call = (id: number, name: string, args: object) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })

describe('molink-image MCP server', () => {
  it('initializes and lists tools', async () => {
    const [init, list] = await rpc([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    ])
    expect(init.result.serverInfo.name).toBe('molink-image')
    expect(list.result.tools.map((t: any) => t.name)).toEqual(['generate_image', 'edit_image', 'list_image_models'])
  })

  it('generates with gpt-image through /v1/images/generations', async () => {
    const [res] = await rpc([call(1, 'generate_image', { prompt: '一只猫', n: 2 })])
    expect(res.result.isError).toBeUndefined()
    const images = res.result.content.filter((c: any) => c.type === 'image')
    expect(images.length).toBe(2)
    expect(res.result.content[0].text).toContain('gpt-image-2.6-flare')
    expect(seen.some((s) => s.startsWith('POST /v1/images/generations Bearer sk-test'))).toBe(true)
  })

  it('generates with Gemini through chat completions', async () => {
    const [res] = await rpc([call(1, 'generate_image', { prompt: '一只猫', model: 'gemini-2.5-flash-image' })])
    expect(res.result.content.filter((c: any) => c.type === 'image').length).toBe(1)
  })

  it('edits the newest attachment when no path is given (skipping thumbnails)', async () => {
    const [res] = await rpc([call(1, 'edit_image', { prompt: '改成水彩风格' })])
    expect(res.result.isError).toBeUndefined()
    expect(res.result.content[0].text).toContain('cat.png')
    expect(res.result.content[0].text).not.toContain('_thumb')
  })

  it('edits with Gemini by sending the image inline', async () => {
    const [res] = await rpc([call(1, 'edit_image', { prompt: '加一顶帽子', image_paths: [join(dir, 'attachments', 'cat.png')], model: 'gemini-2.5-flash-image' })])
    expect(res.result.content.filter((c: any) => c.type === 'image').length).toBe(1)
  })

  it('keeps a GPT image model the caller names, but not a Gemini one', async () => {
    const [kept] = await rpc([call(1, 'generate_image', { prompt: '一只猫', model: 'gpt-image-1' })])
    expect(kept.result.content[0].text).toContain('gpt-image-1')
    // The agent likes to name a Gemini model the group cannot route; that must
    // fall back to the GPT image model instead of failing with 404.
    const [fallback] = await rpc([call(1, 'generate_image', { prompt: '一只猫', model: 'gemini-3.1-flash-image' })])
    expect(fallback.result.isError).toBeUndefined()
    expect(fallback.result.content[0].text).toContain('gpt-image-2.6-flare')
  })

  it('rejects a prompt-less call and reports missing login', async () => {
    const [bad] = await rpc([call(1, 'generate_image', { prompt: '' })])
    expect(bad.result.isError).toBe(true)
    expect(bad.result.content[0].text).toContain('prompt 不能为空')
    const [noKey] = await rpc([call(1, 'generate_image', { prompt: 'x' })], { MOLINK_IMAGE_KEY: '' })
    expect(noKey.result.content[0].text).toContain('还没有登录 MoLink')
  })
})
