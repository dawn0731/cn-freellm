import crypto from 'node:crypto'
import express, { type Express, type NextFunction, type Request, type Response } from 'express'
import type { Config } from './env.js'
import type { Db } from './db.js'
import type { RateKeeper } from './ratelimit.js'
import { adminRouter } from './routes/admin.js'
import { chatRouter } from './routes/chat.js'
import { modelsRouter } from './routes/models.js'

export interface AppDeps {
  db: Db
  config: Config
  keeper: RateKeeper
  staticDir: string
}

function tokenEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest()
  const hb = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(ha, hb)
}

function bearerToken(req: Request): string | null {
  const auth = req.headers.authorization
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim()
  const xkey = req.headers['x-api-key']
  if (typeof xkey === 'string' && xkey.trim()) return xkey.trim()
  return null
}

function isLoopback(ip: string | undefined): boolean {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
}

// 拒绝来自其它网页的跨域读取，防止恶意站点窃取网关密钥
function isLocalOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
}

export function createApp(deps: AppDeps): Express {
  const { db, config, keeper, staticDir } = deps
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '10mb' }))

  app.use((req, res, next) => {
    // gateway-key 接口不带 CORS 头：即使被网页请求，浏览器也无法读取响应
    if (req.path !== '/api/gateway-key') {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-API-Key')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.method === 'OPTIONS') {
      res.sendStatus(204)
      return
    }
    next()
  })

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, service: 'cn-freellm' })
  })

  // 仅本机（回环地址 + 本机 Origin）可免认证读取网关密钥，供控制台首次登录。
  // 必须挂在鉴权中间件之前，否则拿不到密钥就永远无法登录。
  app.get('/api/gateway-key', (req, res) => {
    const origin = req.headers.origin
    if (!isLoopback(req.ip) || (origin !== undefined && !isLocalOrigin(origin))) {
      res.status(403).json({ error: { message: '仅本机可获取网关密钥', type: 'forbidden' } })
      return
    }
    res.json({ gatewayKey: db.getSetting('gateway_key') })
  })

  app.use(['/v1', '/api'], (req: Request, res: Response, next: NextFunction) => {
    const gatewayKey = db.getSetting('gateway_key')
    if (!gatewayKey) {
      res.status(500).json({ error: { message: '网关密钥尚未初始化', type: 'server_error' } })
      return
    }
    const token = bearerToken(req)
    if (!token || !tokenEqual(token, gatewayKey)) {
      res.status(401).json({ error: { message: '无效的 API Key（网关密钥见启动日志或控制台）', type: 'invalid_api_key' } })
      return
    }
    next()
  })

  app.use('/v1', modelsRouter(db))
  app.use('/v1', chatRouter({ db, config, keeper }))
  app.use('/api', adminRouter({ db }))

  app.use(express.static(staticDir))

  app.use((_req, res) => {
    res.status(404).json({ error: { message: '接口不存在', type: 'not_found' } })
  })

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number })?.status ?? (err as { statusCode?: number })?.statusCode ?? 500
    const message = err instanceof Error ? err.message : '服务器内部错误'
    if (status >= 500) console.error('[cn-freellm]', err)
    if (!res.headersSent) {
      res
        .status(status >= 400 && status < 600 ? status : 500)
        .json({ error: { message, type: status === 400 ? 'invalid_request_error' : 'server_error' } })
    } else {
      res.end()
    }
  })

  return app
}
