import Database from 'better-sqlite3'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { decrypt, encrypt } from './crypto.js'

const sha256 = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')

export interface KeyRow {
  id: number
  platform: string
  key_enc: string
  label: string | null
  enabled: number
  status: string
  created_at: string
}

export interface UsageLogRow {
  id: number
  ts: string
  key_id: number | null
  platform: string
  model: string
  ok: number
  status_code: number | null
  prompt_tokens: number | null
  completion_tokens: number | null
  latency_ms: number | null
  error: string | null
}

// 国内平台按北京时间（UTC+8）重置每日配额
export function beijingDate(d = new Date()): string {
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

export class Db {
  private db: Database.Database

  constructor(dbPath: string, private encryptionKey: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS api_keys (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        platform TEXT NOT NULL,
        key_enc TEXT NOT NULL,
        key_hash TEXT,
        label TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'unknown',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS usage_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT NOT NULL DEFAULT (datetime('now')),
        key_id INTEGER,
        platform TEXT NOT NULL,
        model TEXT NOT NULL,
        ok INTEGER NOT NULL,
        status_code INTEGER,
        prompt_tokens INTEGER,
        completion_tokens INTEGER,
        latency_ms INTEGER,
        error TEXT
      );
      CREATE TABLE IF NOT EXISTS rate_counters (
        key_id INTEGER NOT NULL,
        platform TEXT NOT NULL,
        date TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (key_id, platform, date)
      );
      CREATE INDEX IF NOT EXISTS idx_usage_ts ON usage_logs(ts);
      CREATE INDEX IF NOT EXISTS idx_usage_platform_ts ON usage_logs(platform, ts);
    `)
    // v0.1.1 修复：去重曾比较密文，但 AES-GCM 随机 IV 使同一密钥密文每次不同，改为哈希去重
    const cols = this.db.prepare('PRAGMA table_info(api_keys)').all() as { name: string }[]
    if (!cols.some(c => c.name === 'key_hash')) {
      this.db.exec('ALTER TABLE api_keys ADD COLUMN key_hash TEXT')
    }
  }

  getSetting(k: string): string | null {
    const row = this.db.prepare('SELECT v FROM settings WHERE k = ?').get(k) as { v: string } | undefined
    return row?.v ?? null
  }

  setSetting(k: string, v: string): void {
    this.db.prepare('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v)
  }

  addKey(platform: string, key: string, label: string | null): { id: number; duplicate: boolean } {
    // 密文因随机 IV 不可比较，去重依赖确定性哈希
    const keyHash = sha256(`${platform}:${key}`)
    const existing = this.db
      .prepare('SELECT id FROM api_keys WHERE platform = ? AND key_hash = ?')
      .get(platform, keyHash) as { id: number } | undefined
    if (existing) return { id: existing.id, duplicate: true }
    const keyEnc = encrypt(key, this.encryptionKey)
    const info = this.db
      .prepare('INSERT INTO api_keys (platform, key_enc, key_hash, label) VALUES (?, ?, ?, ?)')
      .run(platform, keyEnc, keyHash, label)
    return { id: Number(info.lastInsertRowid), duplicate: false }
  }

  listKeys(): KeyRow[] {
    return this.db.prepare('SELECT * FROM api_keys ORDER BY id').all() as KeyRow[]
  }

  getKey(id: number): KeyRow | undefined {
    return this.db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id) as KeyRow | undefined
  }

  deleteKey(id: number): boolean {
    const info = this.db.prepare('DELETE FROM api_keys WHERE id = ?').run(id)
    this.db.prepare('DELETE FROM rate_counters WHERE key_id = ?').run(id)
    return info.changes > 0
  }

  setEnabled(id: number, enabled: boolean): void {
    this.db.prepare('UPDATE api_keys SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id)
  }

  setKeyStatus(id: number, status: 'ok' | 'invalid' | 'unknown'): void {
    this.db.prepare('UPDATE api_keys SET status = ? WHERE id = ?').run(status, id)
  }

  decryptKey(row: KeyRow): string {
    return decrypt(row.key_enc, this.encryptionKey)
  }

  logUsage(entry: {
    keyId: number | null
    platform: string
    model: string
    ok: boolean
    statusCode: number | null
    promptTokens: number | null
    completionTokens: number | null
    latencyMs: number | null
    error?: string | null
  }): void {
    this.db
      .prepare(
        `INSERT INTO usage_logs (key_id, platform, model, ok, status_code, prompt_tokens, completion_tokens, latency_ms, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.keyId,
        entry.platform,
        entry.model,
        entry.ok ? 1 : 0,
        entry.statusCode,
        entry.promptTokens,
        entry.completionTokens,
        entry.latencyMs,
        entry.error ? String(entry.error).slice(0, 500) : null,
      )
  }

  dailyCount(keyId: number, platform: string, date: string): number {
    const row = this.db
      .prepare('SELECT count FROM rate_counters WHERE key_id = ? AND platform = ? AND date = ?')
      .get(keyId, platform, date) as { count: number } | undefined
    return row?.count ?? 0
  }

  bumpDaily(keyId: number, platform: string, date: string): number {
    this.db
      .prepare(
        `INSERT INTO rate_counters (key_id, platform, date, count) VALUES (?, ?, ?, 1)
         ON CONFLICT(key_id, platform, date) DO UPDATE SET count = count + 1`,
      )
      .run(keyId, platform, date)
    return this.dailyCount(keyId, platform, date)
  }

  stats(days: number) {
    const since = `datetime('now', '-${Math.max(1, days)} day')`
    const total = this.db
      .prepare(
        `SELECT COUNT(*) AS requests, COALESCE(SUM(ok), 0) AS ok,
                COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
                COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
                COALESCE(AVG(latency_ms), 0) AS avg_latency
         FROM usage_logs WHERE ts >= ${since}`,
      )
      .get() as {
      requests: number
      ok: number
      prompt_tokens: number
      completion_tokens: number
      avg_latency: number
    }
    const byPlatform = this.db
      .prepare(
        `SELECT platform, COUNT(*) AS requests, COALESCE(SUM(ok), 0) AS ok,
                COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS tokens,
                COALESCE(AVG(latency_ms), 0) AS avg_latency
         FROM usage_logs WHERE ts >= ${since} GROUP BY platform ORDER BY requests DESC`,
      )
      .all() as { platform: string; requests: number; ok: number; tokens: number; avg_latency: number }[]
    const byModel = this.db
      .prepare(
        `SELECT platform, model, COUNT(*) AS requests, COALESCE(SUM(ok), 0) AS ok
         FROM usage_logs WHERE ts >= ${since} GROUP BY platform, model ORDER BY requests DESC LIMIT 20`,
      )
      .all() as { platform: string; model: string; requests: number; ok: number }[]
    const recentErrors = this.db
      .prepare(
        `SELECT ts, platform, model, status_code, error FROM usage_logs
         WHERE ok = 0 AND ts >= ${since} ORDER BY id DESC LIMIT 30`,
      )
      .all() as { ts: string; platform: string; model: string; status_code: number | null; error: string | null }[]
    return { total, byPlatform, byModel, recentErrors }
  }

  close(): void {
    this.db.close()
  }
}
