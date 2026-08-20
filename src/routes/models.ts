import { Router } from 'express'
import { allEntries } from '../catalog.js'
import type { Db } from '../db.js'

const AUTO_IDS = new Set(['auto', 'auto:smart', 'auto:fast'])

export function modelsRouter(db: Db): Router {
  const router = Router()
  const created = Math.floor(Date.now() / 1000)
  const configuredPlatforms = () => new Set(db.listKeys().filter(k => k.enabled).map(k => k.platform))

  router.get('/models', (_req, res) => {
    const configured = configuredPlatforms()
    const data: unknown[] = [
      { id: 'auto', object: 'model', owned_by: 'cn-freellm', description: '均衡路由：长期免费优先，自动故障转移' },
      { id: 'auto:smart', object: 'model', owned_by: 'cn-freellm', description: '智能路由：优先大模型' },
      { id: 'auto:fast', object: 'model', owned_by: 'cn-freellm', description: '极速路由：优先小模型低延迟' },
    ]
    for (const { platform, model } of allEntries()) {
      const available = configured.has(platform.id)
      const base = {
        object: 'model',
        created,
        owned_by: platform.id,
        ctx: model.ctx,
        tier: model.tier,
        free: model.free,
        available,
      }
      data.push({ id: model.id, ...base })
      data.push({ id: `${platform.id}/${model.id}`, ...base, name: model.name })
    }
    res.json({ object: 'list', data })
  })

  router.get('/models/:id', (req, res) => {
    const id = String(req.params.id)
    if (AUTO_IDS.has(id)) {
      res.json({ id, object: 'model', created, owned_by: 'cn-freellm' })
      return
    }
    const configured = configuredPlatforms()
    const entries = allEntries()
    const entry = entries.find(e => `${e.platform.id}/${e.model.id}` === id) ?? entries.find(e => e.model.id === id)
    if (!entry) {
      res.status(404).json({
        error: { message: `模型 '${id}' 不存在`, type: 'invalid_request_error', param: null, code: 'model_not_found' },
      })
      return
    }
    res.json({
      id,
      object: 'model',
      created,
      owned_by: entry.platform.id,
      ctx: entry.model.ctx,
      tier: entry.model.tier,
      free: entry.model.free,
      available: configured.has(entry.platform.id),
    })
  })

  return router
}
