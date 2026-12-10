/**
 * MoLink browser login: loopback receiver + authorize URL.
 *
 * Flow: the app binds 127.0.0.1 on a free port, opens
 *   https://getmolinkapi.com/oem/client-authorize?client=craft&port=<p>&state=<s>
 * in the browser; after the signed-in user approves, that page POSTs
 * `token`, `state`, `expires_at` as a form to http://127.0.0.1:<p>/molink/callback.
 * The token never appears in a URL, browser history or app log.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { MOLINK_AUTHORIZE_CLIENT, MOLINK_AUTHORIZE_PATH, MOLINK_ORIGIN, PRODUCT_NAME } from './brand.ts'

export interface LoginGrant {
  accessToken: string
  /** Unix seconds; 0 when unknown. */
  expiresAt: number
}

export interface LoginSession {
  authorizeUrl: string
  port: number
  /** Resolves with the grant, rejects on timeout, cancel or a bad callback. */
  result: Promise<LoginGrant>
  cancel: () => void
}

const CALLBACK_PATH = '/molink/callback'
const MAX_BODY_BYTES = 8 * 1024

export function buildAuthorizeUrl(port: number, state: string, origin = MOLINK_ORIGIN): string {
  const url = new URL(MOLINK_AUTHORIZE_PATH, origin)
  url.searchParams.set('client', MOLINK_AUTHORIZE_CLIENT)
  url.searchParams.set('port', String(port))
  url.searchParams.set('state', state)
  return url.toString()
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('callback body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function page(title: string, body: string, ok: boolean): string {
  const color = ok ? '#16a34a' : '#dc2626'
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,-apple-system,"Microsoft YaHei",sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f8fafc;color:#0f172a}
.card{background:#fff;border-radius:16px;padding:40px 48px;box-shadow:0 10px 30px rgba(15,23,42,.08);text-align:center;max-width:420px}
h1{font-size:20px;margin:0 0 12px;color:${color}}p{margin:0;color:#475569;line-height:1.6}</style></head>
<body><div class="card"><h1>${title}</h1><p>${body}</p></div></body></html>`
}

export interface StartLoginOptions {
  origin?: string
  timeoutMs?: number
  /** Override for tests; production picks a free port. */
  port?: number
}

/** Starts the loopback receiver. The caller opens `authorizeUrl` in the browser. */
export async function startBrowserLogin(options: StartLoginOptions = {}): Promise<LoginSession> {
  const state = randomBytes(32).toString('base64url')
  const timeoutMs = options.timeoutMs ?? 10 * 60_000
  let settle: { resolve: (g: LoginGrant) => void; reject: (e: Error) => void } | null = null
  const result = new Promise<LoginGrant>((resolve, reject) => {
    settle = { resolve, reject }
  })
  // The caller may await `result` late; never surface an unhandled rejection.
  result.catch(() => {})

  let server: Server | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const finish = (error: Error | null, grant?: LoginGrant) => {
    if (!settle) return
    const s = settle
    settle = null
    if (timer) clearTimeout(timer)
    server?.close()
    server = null
    if (error) s.reject(error)
    else s.resolve(grant!)
  }

  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname !== CALLBACK_PATH) {
      res.writeHead(404).end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end()
      return
    }
    try {
      const form = new URLSearchParams(await readBody(req))
      const token = form.get('token') ?? ''
      const returnedState = form.get('state') ?? ''
      if (!safeEqual(returnedState, state)) {
        // Wrong or replayed state: refuse, but keep waiting for the real callback.
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(page('授权未完成', '这个授权请求不是本客户端发起的，请回到客户端重新登录。', false))
        return
      }
      if (!/^nap_[A-Za-z0-9]{20,}$/.test(token)) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(page('授权未完成', '没有收到有效的访问令牌，请回到客户端重新登录。', false))
        finish(new Error('MoLink returned an invalid access token'))
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(page('登录成功', `已授权 ${PRODUCT_NAME}，可以关闭此页面回到客户端。`, true))
      finish(null, { accessToken: token, expiresAt: Number(form.get('expires_at')) || 0 })
    } catch (error) {
      res.writeHead(400).end()
      finish(error instanceof Error ? error : new Error(String(error)))
    }
  })

  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject)
    server!.listen(options.port ?? 0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  timer = setTimeout(() => finish(new Error('登录超时，请重试')), timeoutMs)
  return {
    authorizeUrl: buildAuthorizeUrl(port, state, options.origin),
    port,
    result,
    cancel: () => finish(new Error('登录已取消')),
  }
}
