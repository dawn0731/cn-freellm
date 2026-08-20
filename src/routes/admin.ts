import { Router } from 'express'
import { PLATFORMS, type Tier } from '../catalog.js'
import type { Db } from '../db.js'
import { callUpstream } from '../upstream.js'

const TIER_ORDER: Record<Tier, number> = { small: 0, medium: 1, large: 2, frontier: 3 }

export interface AdminDeps {
  db: Db
}

export function adminRouter(deps: AdminDeps): Router {
  const { db } = deps
  const router = Router()

  router.get('/platforms', (_req, res) => {
    const keys = db.listKeys()
    res.json(
      PLATFORMS.map(p => ({
        id: p.id,
        name: p.name,
        baseUrl: p.baseUrl,
        keyUrl: p.keyUrl,
        free: p.free,
        keyHint: p.keyHint ?? null,
        dailyBudget: p.dailyBudget ?? null,
        keyCount: keys.filter(k => k.platform === p.id).length,
        models: p.models.map(m => ({ id: m.id, name: m.name, tier: m.tier, ctx: m.ctx, free: m.free, rpm: m.rpm ?? null, note: m.note ?? null })),
      })),
    )
  })

  router.get('/keys', (_req, res) => {
    const rows = db.listKeys()
    res.json(
      rows.map(r => ({
        id: r.id,
        platform: r.platform,
        platformName: PLATFORMS.find(p => p.id === r.platform)?.name ?? r.platform,
        label: r.label,
        masked: null,
        enabled: r.enabled === 1,
        status: r.status,
        createdAt: r.created_at,
      })),
    )
  })

  router.post('/keys', (req, res) => {
    const { platform, key, label } = req.body as { platform?: string; key?: string; label?: string }
    if (!platform || !PLATFORMS.some(p => p.id === platform)) {
      res.status(400).json({ error: { message: 'platform 无效', type: 'invalid_request' } })
      return
    }
    if (!key || typeof key !== 'string' || key.trim().length < 8) {
      res.status(400).json({ error: { message: 'key 不能为空（至少 8 个字符）', type: 'invalid_request' } })
      return
    }
    const { id, duplicate } = db.addKey(platform, key.trim(), label?.trim() || null)
    res.status(duplicate ? 200 : 201).json({ id, duplicate })
  })

  router.delete('/keys/:id', (req, res) => {
    const ok = db.deleteKey(Number(req.params.id))
    if (!ok) {
      res.status(404).json({ error: { message: '密钥不存在', type: 'not_found' } })
      return
    }
    res.json({ ok: true })
  })

  router.post('/keys/:id/toggle', (req, res) => {
    const row = db.getKey(Number(req.params.id))
    if (!row) {
      res.status(404).json({ error: { message: '密钥不存在', type: 'not_found' } })
      return
    }
    db.setEnabled(row.id, row.enabled !== 1)
    res.json({ ok: true, enabled: row.enabled !== 1 })
  })

  // 用平台最便宜的模型发一次 1 token 请求验证密钥有效性
  router.post('/keys/:id/validate', async (req, res) => {
    const row = db.getKey(Number(req.params.id))
    if (!row) {
      res.status(404).json({ error: { message: '密钥不存在', type: 'not_found' } })
      return
    }
    const platform = PLATFORMS.find(p => p.id === row.platform)
    if (!platform) {
      res.status(400).json({ error: { message: '未知平台', type: 'invalid_request' } })
      return
    }
    const model = [...platform.models].sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier])[0]
    let apiKey: string
    try {
      apiKey = db.decryptKey(row)
    } catch {
      db.setKeyStatus(row.id, 'invalid')
      res.json({ ok: false, status: 'invalid', message: '密钥解密失败（加密密钥不匹配）' })
      return
    }
    const result = await callUpstream(
      platform,
      apiKey,
      model.id,
      { messages: [{ role: 'user', content: 'hi' }], max_tokens: 1 },
      { stream: false, timeoutMs: 20_000 },
    )
    if (result.ok) {
      db.setKeyStatus(row.id, 'ok')
      res.json({ ok: true, status: 'ok', model: model.id })
    } else {
      const invalid = result.status === 401 || result.status === 403
      db.setKeyStatus(row.id, invalid ? 'invalid' : 'unknown')
      res.json({ ok: false, status: invalid ? 'invalid' : 'unknown', httpStatus: result.status, message: result.errorText.slice(0, 300) })
    }
  })

  router.get('/stats', (req, res) => {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 1))
    res.json(db.stats(days))
  })

  return router
}
