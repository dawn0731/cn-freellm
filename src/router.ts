import { PLATFORMS, TIER_WEIGHT, type ModelDef, type PlatformDef, type Tier } from './catalog.js'
import type { KeyRow } from './db.js'
import { beijingDate, type Db } from './db.js'
import type { RateKeeper } from './ratelimit.js'

export type Strategy = 'balanced' | 'smart' | 'fast'

export interface Candidate {
  key: KeyRow
  platform: PlatformDef
  model: ModelDef
  score: number
}

// 平台×模型的近期成功率（带先验，避免新模型被一次失败打死）
const reliability = new Map<string, { ok: number; total: number }>()

// 平台×模型的近期延迟 EWMA（毫秒），供 fast 策略避开慢平台
const latencyEwma = new Map<string, number>()

export function recordResult(platformId: string, modelId: string, ok: boolean): void {
  const k = `${platformId}|${modelId}`
  const cur = reliability.get(k) ?? { ok: 2, total: 4 }
  reliability.set(k, { ok: cur.ok + (ok ? 1 : 0), total: cur.total + 1 })
}

export function getReliability(platformId: string, modelId: string): number {
  const cur = reliability.get(`${platformId}|${modelId}`)
  if (!cur) return 0.5
  return Math.min(1, Math.max(0, cur.ok / cur.total))
}

export function recordLatency(platformId: string, modelId: string, ms: number): void {
  const k = `${platformId}|${modelId}`
  const cur = latencyEwma.get(k)
  latencyEwma.set(k, cur === undefined ? ms : cur * 0.7 + ms * 0.3)
}

export function getLatency(platformId: string, modelId: string): number {
  return latencyEwma.get(`${platformId}|${modelId}`) ?? 1500
}

export interface ParsedRequest {
  strategy: Strategy
  pinnedPlatform?: string
  pinnedModel?: string
}

export function parseRequestedModel(requested: string | undefined): ParsedRequest {
  const raw = (requested ?? 'auto').trim()
  if (raw === 'auto' || raw === 'auto:balanced') return { strategy: 'balanced' }
  if (raw === 'auto:smart') return { strategy: 'smart' }
  if (raw === 'auto:fast') return { strategy: 'fast' }
  const slash = raw.indexOf('/')
  if (slash > 0) {
    const maybePlatform = raw.slice(0, slash).toLowerCase()
    if (PLATFORMS.some(p => p.id === maybePlatform)) {
      return { strategy: 'balanced', pinnedPlatform: maybePlatform, pinnedModel: raw.slice(slash + 1) }
    }
  }
  return { strategy: 'balanced', pinnedModel: raw }
}

function tierScore(tier: Tier, strategy: Strategy): number {
  if (strategy === 'fast') {
    const inverse: Record<Tier, number> = { small: 1.0, medium: 0.8, large: 0.5, frontier: 0.3 }
    return inverse[tier]
  }
  if (strategy === 'smart') return TIER_WEIGHT[tier]
  return TIER_WEIGHT[tier] * 0.7 + 0.3
}

function scoreCandidate(platform: PlatformDef, model: ModelDef, strategy: Strategy, db: Db, keyId: number): number {
  let score = tierScore(model.tier, strategy)
  score *= 0.5 + 0.5 * getReliability(platform.id, model.id)
  if (model.free === 'always') score *= 1.15
  if (platform.dailyBudget) {
    const used = db.dailyCount(keyId, platform.id, beijingDate())
    const remaining = Math.max(0, 1 - used / platform.dailyBudget)
    score *= 0.2 + 0.8 * remaining
  }
  // fast 策略叠加近期延迟：500ms 以内不扣分，之后线性降权（2000ms 得 1/4）
  if (strategy === 'fast') {
    score *= Math.min(1, 500 / Math.max(500, getLatency(platform.id, model.id)))
  }
  return score
}

// 不考虑可用 key 的目录匹配，用于区分「模型不存在」与「暂无可用候选」
export function catalogMatches(req: ParsedRequest): { platform: PlatformDef; model: ModelDef }[] {
  const out: { platform: PlatformDef; model: ModelDef }[] = []
  for (const platform of PLATFORMS) {
    if (req.pinnedPlatform && platform.id !== req.pinnedPlatform) continue
    for (const model of platform.models) {
      if (!req.pinnedModel || model.id.toLowerCase() === req.pinnedModel.toLowerCase()) {
        out.push({ platform, model })
      }
    }
  }
  return out
}

export function resolveCandidates(
  requested: string | undefined,
  keys: KeyRow[],
  keeper: RateKeeper,
  db: Db,
): { candidates: Candidate[]; matchesExist: boolean } {
  const req = parseRequestedModel(requested)
  const matches = catalogMatches(req)
  if (matches.length === 0) return { candidates: [], matchesExist: false }

  const modelsByPlatform = new Map<string, ModelDef[]>()
  for (const m of matches) {
    const list = modelsByPlatform.get(m.platform.id) ?? []
    list.push(m.model)
    modelsByPlatform.set(m.platform.id, list)
  }

  const candidates: Candidate[] = []
  for (const key of keys) {
    if (!key.enabled) continue
    const platform = PLATFORMS.find(p => p.id === key.platform)
    if (!platform) continue
    const models = modelsByPlatform.get(platform.id)
    if (!models) continue
    for (const model of models) {
      candidates.push({ key, platform, model, score: scoreCandidate(platform, model, req.strategy, db, key.id) })
    }
  }

  const usable = candidates.filter(c => keeper.cooldown(candidateScope(c.key.id, c.platform.id, c.model.id)) === null)
  usable.sort((a, b) => b.score - a.score)
  return { candidates: usable, matchesExist: true }
}

export function candidateScope(keyId: number, platformId: string, modelId: string): string {
  return `${keyId}|${platformId}|${modelId}`
}
