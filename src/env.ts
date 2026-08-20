import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export interface Config {
  host: string
  port: number
  dataDir: string
  dbPath: string
  encryptionKey: string
  requestTimeoutMs: number
  streamStallTimeoutMs: number
  maxAttempts: number
}

function parseDotEnv(file: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (!fs.existsSync(file)) return out
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!m) continue
    let v = m[2]
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1)
    }
    out[m[1]] = v
  }
  return out
}

function loadOrCreateEncryptionKey(dataDir: string): string {
  const fromEnv = process.env.ENCRYPTION_KEY?.trim()
  if (fromEnv) {
    if (!/^[0-9a-fA-F]{64}$/.test(fromEnv)) {
      console.error('[cn-freellm] ENCRYPTION_KEY 必须是 64 位 hex（可用 openssl rand -hex 32 生成）')
      process.exit(1)
    }
    return fromEnv.toLowerCase()
  }
  const keyFile = path.join(dataDir, '.encryption-key')
  if (fs.existsSync(keyFile)) {
    const k = fs.readFileSync(keyFile, 'utf8').trim()
    if (/^[0-9a-fA-F]{64}$/.test(k)) return k.toLowerCase()
  }
  const k = crypto.randomBytes(32).toString('hex')
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(keyFile, k, { mode: 0o600 })
  console.warn(`[cn-freellm] 未设置 ENCRYPTION_KEY，已自动生成开发密钥：${keyFile}（生产环境请显式配置）`)
  return k
}

export function loadConfig(rootDir: string): Config {
  const env = parseDotEnv(path.join(rootDir, '.env'))
  for (const [k, v] of Object.entries(env)) {
    if (process.env[k] === undefined) process.env[k] = v
  }
  const dataDir = path.resolve(rootDir, process.env.DATA_DIR || 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  return {
    host: process.env.HOST || '127.0.0.1',
    port: Number(process.env.PORT || 3210),
    dataDir,
    dbPath: process.env.DB_PATH ? path.resolve(rootDir, process.env.DB_PATH) : path.join(dataDir, 'cn-freellm.db'),
    encryptionKey: loadOrCreateEncryptionKey(dataDir),
    requestTimeoutMs: Number(process.env.REQUEST_TIMEOUT_MS || 120_000),
    streamStallTimeoutMs: Number(process.env.STREAM_STALL_TIMEOUT_MS || 60_000),
    maxAttempts: Number(process.env.MAX_ATTEMPTS || 8),
  }
}
