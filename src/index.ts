import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createApp } from './app.js'
import { loadConfig } from './env.js'
import { Db } from './db.js'
import { RateKeeper } from './ratelimit.js'

const rootDir = path.resolve(import.meta.dirname, '..')
const config = loadConfig(rootDir)

const db = new Db(config.dbPath, config.encryptionKey)

let gatewayKey = db.getSetting('gateway_key')
if (!gatewayKey) {
  gatewayKey = 'cn-sk-' + crypto.randomBytes(16).toString('hex')
  db.setSetting('gateway_key', gatewayKey)
}

const keeper = new RateKeeper()
setInterval(() => keeper.sweep(), 10 * 60_000).unref()

function resolveStaticDir(): string {
  const distPublic = path.join(rootDir, 'dist', 'public')
  const srcPublic = path.join(rootDir, 'src', 'public')
  if (fs.existsSync(distPublic)) return distPublic
  return srcPublic
}

const app = createApp({ db, config, keeper, staticDir: resolveStaticDir() })

app.listen(config.port, config.host, () => {
  const line = '='.repeat(56)
  console.log(`\n${line}`)
  console.log('  cn-freellm · 国内免费大模型聚合网关')
  console.log(line)
  console.log(`  控制台      http://${config.host}:${config.port}`)
  console.log(`  OpenAI 端点  http://${config.host}:${config.port}/v1`)
  console.log(`  网关密钥     ${gatewayKey}`)
  console.log(`  数据目录     ${config.dataDir}`)
  console.log(line)
  console.log('  curl 示例:')
  console.log(`  curl http://${config.host}:${config.port}/v1/chat/completions \\`)
  console.log(`    -H "Authorization: Bearer ${gatewayKey}" \\`)
  console.log('    -H "Content-Type: application/json" \\')
  console.log(`    -d '{"model":"auto","messages":[{"role":"user","content":"你好"}]}'`)
  console.log(line + '\n')
})

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    db.close()
    process.exit(0)
  })
}
