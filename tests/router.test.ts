import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { Db, beijingDate } from '../src/db.js'
import { RateKeeper } from '../src/ratelimit.js'
import { candidateScope, catalogMatches, parseRequestedModel, recordLatency, resolveCandidates } from '../src/router.js'

const encKey = crypto.randomBytes(32).toString('hex')

function makeDb(): Db {
  return new Db(':memory:', encKey)
}

test('parseRequestedModel 解析', () => {
  assert.equal(parseRequestedModel(undefined).strategy, 'balanced')
  assert.equal(parseRequestedModel('auto').strategy, 'balanced')
  assert.equal(parseRequestedModel('auto:smart').strategy, 'smart')
  assert.equal(parseRequestedModel('auto:fast').strategy, 'fast')
  const pinned = parseRequestedModel('zhipu/glm-4-flash')
  assert.equal(pinned.pinnedPlatform, 'zhipu')
  assert.equal(pinned.pinnedModel, 'glm-4-flash')
  const bare = parseRequestedModel('glm-4-flash')
  assert.equal(bare.pinnedModel, 'glm-4-flash')
  assert.equal(bare.pinnedPlatform, undefined)
})

test('catalogMatches 平台锁定与未知模型', () => {
  assert.ok(catalogMatches(parseRequestedModel('auto')).length > 0)
  const zhipuOnly = catalogMatches(parseRequestedModel('zhipu/glm-4-flash'))
  assert.equal(zhipuOnly.length, 1)
  assert.equal(zhipuOnly[0].platform.id, 'zhipu')
  assert.equal(catalogMatches(parseRequestedModel('gpt-4o')).length, 0)
})

test('resolveCandidates 仅含已配置平台，冷却的候选被排除', () => {
  const db = makeDb()
  const keeper = new RateKeeper()
  db.addKey('zhipu', 'sk-zhipu-key-000000', null)
  db.addKey('siliconflow', 'sk-sf-key-000000', null)

  const { candidates, matchesExist } = resolveCandidates('auto', db.listKeys(), keeper, db)
  assert.ok(matchesExist)
  assert.ok(candidates.length > 0)
  assert.ok(candidates.every(c => c.platform.id === 'zhipu' || c.platform.id === 'siliconflow'))

  const first = candidates[0]
  keeper.cool(candidateScope(first.key.id, first.platform.id, first.model.id), 60_000, 'test')
  const after = resolveCandidates('auto', db.listKeys(), keeper, db).candidates
  assert.ok(
    !after.some(c => c.key.id === first.key.id && c.platform.id === first.platform.id && c.model.id === first.model.id),
  )
})

test('resolveCandidates 未知模型 matchesExist=false（区分 404 与 503）', () => {
  const db = makeDb()
  db.addKey('zhipu', 'sk-zhipu-key-000000', null)
  const { candidates, matchesExist } = resolveCandidates('gpt-4o', db.listKeys(), new RateKeeper(), db)
  assert.equal(matchesExist, false)
  assert.equal(candidates.length, 0)
})

test('fast 策略叠加近期延迟：慢平台降权排序', () => {
  const db = makeDb()
  const keeper = new RateKeeper()
  db.addKey('zhipu', 'sk-zhipu-key-000000', null)
  db.addKey('modelscope', 'sk-ms-key-000000', null)

  // 两个平台都有 large 档免费模型：zhipu/glm-4.7-flash 与 modelscope/ZhipuAI/GLM-4.5
  // 记录 modelscope 持续慢（3000ms）、zhipu 快（300ms）后，fast 策略应优先 zhipu
  for (let i = 0; i < 10; i++) {
    recordLatency('modelscope', 'ZhipuAI/GLM-4.5', 3000)
    recordLatency('zhipu', 'glm-4.7-flash', 300)
  }
  const fast = resolveCandidates('auto:fast', db.listKeys(), keeper, db).candidates
  const zhipuIdx = fast.findIndex(c => c.platform.id === 'zhipu' && c.model.id === 'glm-4.7-flash')
  const msIdx = fast.findIndex(c => c.platform.id === 'modelscope' && c.model.id === 'ZhipuAI/GLM-4.5')
  assert.ok(zhipuIdx >= 0 && msIdx >= 0)
  assert.ok(zhipuIdx < msIdx, `zhipu(${zhipuIdx}) 应排在 modelscope(${msIdx}) 之前`)
})

test('db 密钥增删改查与去重', () => {
  const db = makeDb()
  const a = db.addKey('zhipu', 'sk-dup-key-000000', 'l1')
  const b = db.addKey('zhipu', 'sk-dup-key-000000', 'l2')
  assert.equal(a.duplicate, false)
  assert.equal(b.duplicate, true)
  assert.equal(db.listKeys().length, 1)
  assert.equal(db.decryptKey(db.listKeys()[0]), 'sk-dup-key-000000')
  db.setEnabled(1, false)
  assert.equal(db.listKeys()[0].enabled, 0)
  assert.equal(db.deleteKey(1), true)
  assert.equal(db.listKeys().length, 0)
})

test('db 每日计数与用量统计', () => {
  const db = makeDb()
  db.addKey('modelscope', 'sk-ms-000000', null)
  const date = beijingDate()
  assert.equal(db.bumpDaily(1, 'modelscope', date), 1)
  assert.equal(db.bumpDaily(1, 'modelscope', date), 2)
  assert.equal(db.dailyCount(1, 'modelscope', date), 2)
  db.logUsage({ keyId: 1, platform: 'modelscope', model: 'm', ok: true, statusCode: 200, promptTokens: 3, completionTokens: 5, latencyMs: 100 })
  db.logUsage({ keyId: 1, platform: 'modelscope', model: 'm', ok: false, statusCode: 429, promptTokens: null, completionTokens: null, latencyMs: 50, error: 'rate' })
  const s = db.stats(1)
  assert.equal(s.total.requests, 2)
  assert.equal(s.total.ok, 1)
  assert.equal(s.total.prompt_tokens, 3)
  assert.equal(s.byPlatform[0].platform, 'modelscope')
  assert.equal(s.recentErrors.length, 1)
})

test('beijingDate 格式为 YYYY-MM-DD', () => {
  assert.match(beijingDate(), /^\d{4}-\d{2}-\d{2}$/)
})
