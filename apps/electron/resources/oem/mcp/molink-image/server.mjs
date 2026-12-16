#!/usr/bin/env bun
/**
 * MoLink image MCP server (stdio, JSON-RPC 2.0, newline-delimited).
 * Self-contained: no dependencies, Node APIs only. Runs on the Bun bundled
 * with the app (or any Node 18+).
 *
 * Tools:
 *   generate_image { prompt, model?, size?, quality?, n? }
 *   edit_image     { prompt, image_paths[], model?, size?, quality? }
 *   list_image_models {}
 *
 * gpt-image / dall-e models: POST /v1/images/generations (JSON) and
 * /v1/images/edits (multipart). Other image models (Gemini "nano banana",
 * seedream, flux…): POST /v1/chat/completions; the image is read from
 * message.images[], data-URL content parts or markdown image links.
 *
 * Results come back as MCP `image` content: Craft saves each one under the
 * session's downloads/ folder and tells the agent the path, which the agent
 * then shows with an ```image-preview``` block.
 *
 * Env (injected by the app, never written to disk):
 *   MOLINK_IMAGE_BASE_URL  e.g. https://getmolinkapi.com/v1
 *   MOLINK_IMAGE_KEY       API key of a MoLink group that can draw (chosen by the app,
 *                          not necessarily the group the conversation uses)
 *   MOLINK_IMAGE_DEFAULT_MODEL (optional)
 */

const BASE_URL = (process.env.MOLINK_IMAGE_BASE_URL || 'https://getmolinkapi.com/v1').replace(/\/+$/, '')
const API_KEY = process.env.MOLINK_IMAGE_KEY || ''
const PREFERRED_MODELS = [
  process.env.MOLINK_IMAGE_DEFAULT_MODEL,
  // GPT image models first: they are the ones the MoLink groups actually route.
  // A model the caller names is only used when it is one of these.
  'gpt-image-2.6-sunburst',
  'gpt-image-2.6-flare',
  'gpt-image-2.5-flare',
  'gpt-image-2',
  'gpt-image-1.5',
  'gpt-image-1',
  'gemini-3-pro-image',
  'gemini-3.1-flash-image',
  'gemini-2.5-flash-image',
  'nano-banana-pro',
  'nano-banana',
].filter(Boolean)
// The app raises its MCP call timeout for this source and passes a slightly
// shorter one here, so a slow model fails with a clear message, not a hang.
const REQUEST_TIMEOUT_MS = Number(process.env.MOLINK_IMAGE_TIMEOUT_MS || 55_000)
const MAX_IMAGE_BYTES = 20 * 1024 * 1024

const IMAGE_MODEL = /(gpt-image|dall-e|image|imagen|nano-banana|banana|seedream|flux|jimeng|kolors|recraft|ideogram)/i
const OPENAI_IMAGES_API = /^(gpt-image|dall-e)/i

const TOOLS = [
  {
    name: 'generate_image',
    description:
      'Create images from a text description with MoLink. Use whenever the user asks to draw, paint, design or generate a picture (画一张/生成图片/画个…). ' +
      'Write the prompt in the user\'s language with concrete detail (subject, style, composition, lighting). ' +
      'After the call, show every saved image to the user with an image-preview block, e.g. ```image-preview\\n{"src":"<saved path>","title":"<short title>"}\\n```.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What to draw.' },
        model: { type: 'string', description: 'Image model id. Leave empty for the default; call list_image_models to see the choices.' },
        size: { type: 'string', description: 'WIDTHxHEIGHT, e.g. 1024x1024, 1536x1024 (landscape), 1024x1536 (portrait). Default 1024x1024.' },
        quality: { type: 'string', enum: ['low', 'medium', 'high', 'auto'], description: 'gpt-image only. Default auto.' },
        n: { type: 'integer', minimum: 1, maximum: 4, description: 'Number of images, default 1.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'edit_image',
    description:
      'Edit or transform existing images with MoLink (把这张图改成…/换背景/改风格/合成). ' +
      'image_paths are absolute local paths: an image the user attached (the "[Stored at: …]" path, or a file in the session attachments folder) or one generated earlier ("[Image saved: …]"). ' +
      'If the user attached an image but you do not know its path, pass an empty list and the newest attachment of this session is used. ' +
      'Show the result with an image-preview block like generate_image.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'How to change the image.' },
        image_paths: { type: 'array', items: { type: 'string' }, description: 'Absolute paths of the source images (1–4).' },
        model: { type: 'string', description: 'Image model id. Leave empty for the default.' },
        size: { type: 'string', description: 'Output size WIDTHxHEIGHT; default keeps the model default.' },
        quality: { type: 'string', enum: ['low', 'medium', 'high', 'auto'] },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'list_image_models',
    description: 'List the image models available to the current MoLink group.',
    inputSchema: { type: 'object', properties: {} },
  },
]

class ToolError extends Error {}

async function api(path, init = {}) {
  if (!API_KEY) throw new ToolError('还没有登录 MoLink，无法出图。请先在客户端登录 MoLink。')
  let response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${API_KEY}`, ...(init.headers || {}) },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    if (error?.name === 'TimeoutError') throw new ToolError(`出图超过 ${Math.round(REQUEST_TIMEOUT_MS / 1000)} 秒仍未完成。可以换 quality: "low"/"medium"、缩小尺寸，或稍后重试。`)
    throw new ToolError(`无法连接 MoLink：${error?.message || error}`)
  }
  const text = await response.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    body = undefined
  }
  if (!response.ok) {
    const message = body?.error?.message || body?.message || text.slice(0, 300) || `HTTP ${response.status}`
    if (response.status === 401) throw new ToolError(`MoLink 拒绝了密钥（${message}）。请在客户端重新登录 MoLink。`)
    if (response.status === 402 || /quota|余额|insufficient/i.test(message)) throw new ToolError(`MoLink 余额不足：${message}`)
    // A group with no image channel answers 403. Say so plainly and do not hint
    // at switching groups: the app already picks a group that can draw.
    if (response.status === 403) throw new ToolError(`MoLink 拒绝了这次出图（${message}）。请确认账号有余额，或联系管理员开通出图。`)
    throw new ToolError(`MoLink 出图失败（HTTP ${response.status}）：${message}`)
  }
  return body
}

let cachedModels = null
async function listImageModels() {
  if (cachedModels) return cachedModels
  const body = await api('/models')
  const ids = (body?.data || []).map((m) => m?.id).filter((id) => typeof id === 'string' && IMAGE_MODEL.test(id))
  cachedModels = [...new Set(ids)].sort()
  return cachedModels
}

async function resolveModel(requested) {
  // Auth and balance errors must reach the user; only a broken /models list falls back.
  const models = await listImageModels().catch((error) => {
    if (error instanceof ToolError && /登录|密钥|余额/.test(error.message)) throw error
    return []
  })
  // A named model wins only when the group really has it AND it is a GPT image
  // model. Otherwise the caller picked something this group cannot route (the
  // agent likes to name a Gemini model) and the request 404s.
  if (requested && models.includes(requested) && OPENAI_IMAGES_API.test(requested)) return requested
  const preferred = PREFERRED_MODELS.find((m) => models.includes(m))
  if (preferred) return preferred
  if (models.length) return models[0]
  throw new ToolError('没有可用的出图模型。请确认 MoLink 账号已开通出图（gpt-image 或 Gemini 出图模型），或联系管理员。')
}

function mimeOf(path) {
  const ext = path.toLowerCase().split('.').pop()
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext] || 'image/png'
}

async function readLocalImage(path) {
  const { readFile, stat } = await import('node:fs/promises')
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) throw new ToolError(`找不到图片文件：${path}`)
  if (info.size > MAX_IMAGE_BYTES) throw new ToolError(`图片太大（${Math.round(info.size / 1024 / 1024)} MB），请压缩到 20 MB 以内。`)
  return { bytes: new Uint8Array(await readFile(path)), mime: mimeOf(path), name: path.split(/[\\/]/).pop() || 'image.png' }
}

/** Newest user attachment in this session (skips Craft's _thumb previews). */
async function newestAttachment() {
  const sessionDir = process.env.CRAFT_SESSION_DIR
  if (!sessionDir) return null
  const { readdir, stat } = await import('node:fs/promises')
  const dir = `${sessionDir}/attachments`
  let entries
  try {
    entries = await readdir(dir)
  } catch {
    return null
  }
  let best = null
  for (const name of entries) {
    if (!/\.(png|jpe?g|webp|gif)$/i.test(name) || /_thumb\.png$/i.test(name)) continue
    const info = await stat(`${dir}/${name}`)
    if (!best || info.mtimeMs > best.mtime) best = { path: `${dir}/${name}`, mtime: info.mtimeMs }
  }
  return best?.path ?? null
}

async function fetchImageUrl(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (!response.ok) throw new ToolError(`下载生成的图片失败（HTTP ${response.status}）`)
  const mime = response.headers.get('content-type')?.split(';')[0] || 'image/png'
  return { data: Buffer.from(await response.arrayBuffer()).toString('base64'), mimeType: mime }
}

async function collectOpenAiImages(body, format) {
  const images = []
  for (const item of body?.data || []) {
    if (item?.b64_json) images.push({ data: item.b64_json, mimeType: `image/${format === 'jpeg' ? 'jpeg' : format || 'png'}` })
    else if (item?.url) images.push(await fetchImageUrl(item.url))
  }
  return images
}

const DATA_URL = /data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/gi
const MARKDOWN_IMAGE_URL = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g

async function collectChatImages(body) {
  const images = []
  const message = body?.choices?.[0]?.message || {}
  for (const entry of message.images || []) {
    const url = entry?.image_url?.url || entry?.url
    if (typeof url !== 'string') continue
    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(url)
    if (match) images.push({ mimeType: match[1], data: match[2] })
    else if (/^https?:/i.test(url)) images.push(await fetchImageUrl(url))
  }
  const parts = Array.isArray(message.content) ? message.content : [{ type: 'text', text: message.content || '' }]
  let text = ''
  for (const part of parts) {
    if (part?.type === 'image_url' && typeof part.image_url?.url === 'string') {
      const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(part.image_url.url)
      if (match) images.push({ mimeType: match[1], data: match[2] })
      continue
    }
    if (typeof part?.text === 'string') text += part.text
  }
  if (images.length === 0) {
    for (const m of text.matchAll(DATA_URL)) images.push({ mimeType: m[1], data: m[2] })
    for (const m of text.matchAll(MARKDOWN_IMAGE_URL)) images.push(await fetchImageUrl(m[1]))
  }
  const caption = text.replace(DATA_URL, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim()
  return { images, caption }
}

async function generateImage(args) {
  const prompt = String(args.prompt || '').trim()
  if (!prompt) throw new ToolError('prompt 不能为空')
  const model = await resolveModel(args.model)
  const n = Math.min(Math.max(Number(args.n) || 1, 1), 4)
  if (OPENAI_IMAGES_API.test(model)) {
    const request = { model, prompt, n, size: args.size || '1024x1024' }
    if (args.quality) request.quality = args.quality
    if (/^gpt-image/i.test(model)) request.output_format = 'png'
    const body = await api('/images/generations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) })
    return { model, images: await collectOpenAiImages(body, 'png'), caption: '' }
  }
  const sizeHint = args.size ? `\n\n输出尺寸约为 ${args.size}。` : ''
  const results = { model, images: [], caption: '' }
  for (let i = 0; i < n; i++) {
    const body = await api('/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, modalities: ['image', 'text'], messages: [{ role: 'user', content: `${prompt}${sizeHint}` }] }),
    })
    const { images, caption } = await collectChatImages(body)
    results.images.push(...images)
    results.caption ||= caption
  }
  return results
}

async function editImage(args) {
  const prompt = String(args.prompt || '').trim()
  if (!prompt) throw new ToolError('prompt 不能为空')
  let paths = Array.isArray(args.image_paths) ? args.image_paths.filter((p) => typeof p === 'string' && p.trim()) : []
  if (paths.length === 0) {
    const latest = await newestAttachment()
    if (!latest) throw new ToolError('没有找到要修改的图片。请让用户先把图片拖进对话，或在 image_paths 中给出图片路径。')
    paths = [latest]
  }
  if (paths.length > 4) paths = paths.slice(0, 4)
  const sources = await Promise.all(paths.map(readLocalImage))
  const model = await resolveModel(args.model)

  if (OPENAI_IMAGES_API.test(model)) {
    const form = new FormData()
    form.set('model', model)
    form.set('prompt', prompt)
    if (args.size) form.set('size', args.size)
    if (args.quality) form.set('quality', args.quality)
    if (/^gpt-image/i.test(model)) form.set('output_format', 'png')
    const field = sources.length > 1 ? 'image[]' : 'image'
    for (const src of sources) form.append(field, new Blob([src.bytes], { type: src.mime }), src.name)
    const body = await api('/images/edits', { method: 'POST', body: form })
    return { model, images: await collectOpenAiImages(body, 'png'), caption: '', sources: paths }
  }

  const content = [
    { type: 'text', text: prompt },
    ...sources.map((src) => ({ type: 'image_url', image_url: { url: `data:${src.mime};base64,${Buffer.from(src.bytes).toString('base64')}` } })),
  ]
  const body = await api('/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: false, modalities: ['image', 'text'], messages: [{ role: 'user', content }] }),
  })
  const { images, caption } = await collectChatImages(body)
  return { model, images, caption, sources: paths }
}

function imageResult(result, verb) {
  if (result.images.length === 0) {
    const detail = result.caption ? `模型回复：${result.caption.slice(0, 500)}` : '模型没有返回图片。'
    return { isError: true, content: [{ type: 'text', text: `${result.model} 没有生成图片。${detail} 可以换个说法或换个模型重试。` }] }
  }
  const lines = [`${verb} ${result.images.length} 张图片（模型 ${result.model}）。`]
  if (result.sources) lines.push(`原图：${result.sources.join(', ')}`)
  if (result.caption) lines.push(`模型说明：${result.caption.slice(0, 500)}`)
  lines.push('每张图片保存后会给出 [Image saved: 路径]。请在回复中用 image-preview 代码块展示它们（多张用 items 数组）。')
  return {
    content: [{ type: 'text', text: lines.join('\n') }, ...result.images.map((img) => ({ type: 'image', data: img.data, mimeType: img.mimeType }))],
  }
}

async function callTool(name, args) {
  try {
    switch (name) {
      case 'generate_image':
        return imageResult(await generateImage(args || {}), '已生成')
      case 'edit_image':
        return imageResult(await editImage(args || {}), '已修改并生成')
      case 'list_image_models': {
        const models = await listImageModels()
        return { content: [{ type: 'text', text: models.length ? `可用的出图模型：\n${models.map((m) => `- ${m}`).join('\n')}` : '没有可用的出图模型。' }] }
      }
      default:
        return { isError: true, content: [{ type: 'text', text: `未知工具：${name}` }] }
    }
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: error instanceof ToolError ? error.message : `出图出错：${error?.message || error}` }] }
  }
}

const INSTRUCTIONS =
  'MoLink 出图：用户要画图、生成图片或修改图片时调用 generate_image / edit_image。' +
  '调用后用 ```image-preview``` 代码块展示返回的 [Image saved: 路径]，不要只给出文件路径。修改用户的图片时优先使用附件的 [Stored at: …] 路径。'

function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
}
function replyError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n')
}

async function handle(message) {
  const { id, method, params } = message
  if (method === 'initialize') {
    return reply(id, {
      protocolVersion: params?.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'molink-image', version: '1.0.0' },
      instructions: INSTRUCTIONS,
    })
  }
  if (method === 'notifications/initialized' || id === undefined) return
  if (method === 'ping') return reply(id, {})
  if (method === 'tools/list') return reply(id, { tools: TOOLS })
  if (method === 'tools/call') return reply(id, await callTool(params?.name, params?.arguments))
  return replyError(id, -32601, `Method not found: ${method}`)
}

let buffer = ''
const pending = new Set()
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buffer += chunk
  let newline
  while ((newline = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, newline).trim()
    buffer = buffer.slice(newline + 1)
    if (!line) continue
    let message
    try {
      message = JSON.parse(line)
    } catch {
      replyError(null, -32700, 'Parse error')
      continue
    }
    const job = handle(message).catch((error) => {
      if (message.id !== undefined) replyError(message.id, -32603, String(error?.message || error))
    })
    pending.add(job)
    job.finally(() => pending.delete(job))
  }
})
// Finish in-flight calls before exiting when the client closes stdin.
process.stdin.on('end', () => Promise.allSettled([...pending]).then(() => process.exit(0)))
