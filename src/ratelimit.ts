// 内存态冷却与每分钟计数；每日计数持久化在 db.rate_counters（见 db.ts）
export class RateKeeper {
  private cooldowns = new Map<string, { until: number; reason: string }>()
  private minute = new Map<string, { minuteStart: number; count: number }>()

  cool(scope: string, ms: number, reason: string): void {
    const until = Date.now() + ms
    const cur = this.cooldowns.get(scope)
    if (!cur || cur.until < until) this.cooldowns.set(scope, { until, reason })
  }

  cooldown(scope: string): { until: number; reason: string } | null {
    const cur = this.cooldowns.get(scope)
    if (!cur) return null
    if (cur.until <= Date.now()) {
      this.cooldowns.delete(scope)
      return null
    }
    return cur
  }

  minuteCount(scope: string): number {
    const now = Date.now()
    const cur = this.minute.get(scope)
    if (!cur || now - cur.minuteStart >= 60_000) return 0
    return cur.count
  }

  tickMinute(scope: string): void {
    const now = Date.now()
    const cur = this.minute.get(scope)
    if (!cur || now - cur.minuteStart >= 60_000) {
      this.minute.set(scope, { minuteStart: now, count: 1 })
    } else {
      cur.count++
    }
  }

  sweep(): void {
    const now = Date.now()
    for (const [k, v] of this.cooldowns) if (v.until <= now) this.cooldowns.delete(k)
    for (const [k, v] of this.minute) if (now - v.minuteStart >= 120_000) this.minute.delete(k)
  }
}
