import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PLATFORMS, allEntries, findPlatform } from '../src/catalog.js'

test('平台字段完整', () => {
  for (const p of PLATFORMS) {
    assert.ok(p.id && p.name && p.baseUrl && p.keyUrl, `平台 ${p.id} 字段缺失`)
    assert.ok(p.baseUrl.startsWith('https://'), `${p.id} baseUrl 必须是 https`)
    assert.ok(p.models.length > 0, `${p.id} 没有模型`)
  }
})

test('平台 id 唯一', () => {
  const ids = PLATFORMS.map(p => p.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('平台内模型 id 唯一', () => {
  for (const p of PLATFORMS) {
    const ids = p.models.map(m => m.id)
    assert.equal(new Set(ids).size, ids.length, `${p.id} 模型 id 重复`)
  }
})

test('目录条目数量与检索', () => {
  assert.equal(allEntries().length, PLATFORMS.reduce((n, p) => n + p.models.length, 0))
  assert.equal(findPlatform('zhipu')?.name, '智谱 AI')
  assert.equal(findPlatform('nope'), undefined)
})

test('长期免费平台覆盖主要平台', () => {
  const always = PLATFORMS.filter(p => p.free === 'always').map(p => p.id)
  for (const need of ['zhipu', 'siliconflow', 'modelscope']) {
    assert.ok(always.includes(need), `${need} 应为长期免费平台`)
  }
})
