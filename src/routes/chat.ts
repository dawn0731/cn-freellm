import { Router, type Request, type Response } from 'express'
import type { Config } from '../env.js'
import type { Db } from '../db.js'
import { beijingDate } from '../db.js'
import type { RateKeeper } from '../ratelimit.js'
import { candidateScope, recordLatency, recordResult, resolveCandidates } from '../router.js'
import { callUpstream } from '../upstream.js'

export interface ChatDeps {
  db: Db
  config: Config
  keeper: RateKeeper
}

interface AttemptRecord {
  platform: string
  model: string
  status: number
  error: string
}

function openaiError(res: Response, status: number, message: string, type: string, extra?: unknown) {
  res.status(status).json({ error: { message, type, ...(extra ? { details: extra } : {}) } })
}

export function chatRouter(deps: ChatDeps): Router {
  const { db, config, keeper } = deps
  const router = Router()

  router.post('/chat/completions', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>
    if (!Array.isArray(body?.messages) || body.messages.length === 0) {
      openaiError(res, 400, 'messages 必须是非空数组', 'invalid_request_error')
      return
    }
    if (body.model !== undefined && typeof body.model !== 'string') {
      openaiError(res, 400, 'model 必须是字符串', 'invalid_request_error')
      return
    }
    const stream = body.stream === true

    const keys = db.listKeys()
    if (keys.length === 0) {
      openaiError(res, 503, '尚未配置任何平台密钥：请先在控制台「密钥管理」添加', 'no_keys_configured')
      return
    }

    const { candidates, matchesExist } = resolveCandidates(String(body.model ?? 'auto'), keys, keeper, db)
    if (!matchesExist) {
      openaiError(res, 404, `模型不存在：${body.model}。可用模型见 GET /v1/models，或使用 auto / auto:smart / auto:fast`, 'model_not_found')
      return
    }
    if (candidates.length === 0) {
      openaiError(res, 503, '所有候选模型都处于冷却中（近期失败/限流），请稍后重试', 'routing_exhausted')
      return
    }

    const clientAbort = new AbortController()
    // 注意：req 的 close 在请求体读完后就会触发，必须用 res 的 close 判断真正的客户端断开
    res.on('close', () => {
      if (!res.writableEnded) clientAbort.abort()
    })

    const attempts: AttemptRecord[] = []
    const limit = Math.min(candidates.length, config.maxAttempts)

    for (let i = 0; i < limit; i++) {
      const cand = candidates[i]
      const scope = candidateScope(cand.key.id, cand.platform.id, cand.model.id)

      if (cand.model.rpm && keeper.minuteCount(scope) >= cand.model.rpm) {
        attempts.push({ platform: cand.platform.id, model: cand.model.id, status: 429, error: '本地 RPM 保护' })
        continue
      }
      if (cand.platform.dailyBudget) {
        const used = db.dailyCount(cand.key.id, cand.platform.id, beijingDate())
        if (used >= cand.platform.dailyBudget) {
          attempts.push({
            platform: cand.platform.id,
            model: cand.model.id,
            status: 429,
            error: `已达平台每日额度 ${cand.platform.dailyBudget} 次`,
          })
          continue
        }
      }

      let apiKey: string
      try {
        apiKey = db.decryptKey(cand.key)
      } catch {
        keeper.cool(scope, 3600_000, '解密失败')
        attempts.push({ platform: cand.platform.id, model: cand.model.id, status: 500, error: '密钥解密失败' })
        continue
      }

      keeper.tickMinute(scope)

      const started = Date.now()
      const result = await callUpstream(cand.platform, apiKey, cand.model.id, body, {
        stream,
        timeoutMs: config.requestTimeoutMs,
        clientSignal: clientAbort.signal,
      })
      const latency = Date.now() - started

      if (!result.ok) {
        if (result.abortedByClient) {
          db.logUsage({
            keyId: cand.key.id,
            platform: cand.platform.id,
            model: cand.model.id,
            ok: false,
            statusCode: 499,
            promptTokens: null,
            completionTokens: null,
            latencyMs: latency,
            error: '客户端断开',
          })
          if (!res.writableEnded) res.end()
          return
        }
        if (result.status === 401 || result.status === 403) {
          keeper.cool(scope, 3600_000, '认证失败')
          db.setKeyStatus(cand.key.id, 'invalid')
        } else if (result.status === 404) {
          keeper.cool(scope, 3600_000, '模型不存在')
        } else if (result.status === 429) {
          keeper.cool(scope, result.retryAfterMs ?? 60_000, '限流')
        } else if (result.status === 400) {
          keeper.cool(scope, 30_000, '请求被拒绝')
        } else {
          keeper.cool(scope, 15_000, `上游错误 ${result.status}`)
        }
        recordResult(cand.platform.id, cand.model.id, false)
        db.logUsage({
          keyId: cand.key.id,
          platform: cand.platform.id,
          model: cand.model.id,
          ok: false,
          statusCode: result.status,
          promptTokens: null,
          completionTokens: null,
          latencyMs: latency,
          error: result.errorText,
        })
        attempts.push({ platform: cand.platform.id, model: cand.model.id, status: result.status, error: result.errorText })
        continue
      }

      if (!stream) {
        const json = result.json as { usage?: { prompt_tokens?: number; completion_tokens?: number } }
        const usage = json?.usage
        recordResult(cand.platform.id, cand.model.id, true)
        recordLatency(cand.platform.id, cand.model.id, latency)
        if (cand.platform.dailyBudget) db.bumpDaily(cand.key.id, cand.platform.id, beijingDate())
        db.setKeyStatus(cand.key.id, 'ok')
        db.logUsage({
          keyId: cand.key.id,
          platform: cand.platform.id,
          model: cand.model.id,
          ok: true,
          statusCode: 200,
          promptTokens: usage?.prompt_tokens ?? null,
          completionTokens: usage?.completion_tokens ?? null,
          latencyMs: latency,
        })
        res.setHeader('X-Routed-Via', `${cand.platform.id}/${cand.model.id}`)
        res.status(200).json(json)
        return
      }

      const outcome = await pipeSse(res, result.stream!, `${cand.platform.id}/${cand.model.id}`, config.streamStallTimeoutMs)
      if (!outcome.ok && !outcome.sentAny) {
        keeper.cool(scope, 15_000, '流式失败')
        recordResult(cand.platform.id, cand.model.id, false)
        db.logUsage({
          keyId: cand.key.id,
          platform: cand.platform.id,
          model: cand.model.id,
          ok: false,
          statusCode: 502,
          promptTokens: null,
          completionTokens: null,
          latencyMs: Date.now() - started,
          error: outcome.error ?? '流式失败',
        })
        attempts.push({ platform: cand.platform.id, model: cand.model.id, status: 502, error: outcome.error ?? '流式失败' })
        continue
      }
      recordResult(cand.platform.id, cand.model.id, outcome.ok)
      if (outcome.ok) recordLatency(cand.platform.id, cand.model.id, Date.now() - started)
      if (outcome.sentAny && cand.platform.dailyBudget) db.bumpDaily(cand.key.id, cand.platform.id, beijingDate())
      db.logUsage({
        keyId: cand.key.id,
        platform: cand.platform.id,
        model: cand.model.id,
        ok: outcome.ok,
        statusCode: 200,
        promptTokens: outcome.promptTokens,
        completionTokens: outcome.completionTokens,
        latencyMs: Date.now() - started,
        error: outcome.ok ? null : outcome.error ?? null,
      })
      if (outcome.ok) db.setKeyStatus(cand.key.id, 'ok')
      return
    }

    openaiError(
      res,
      503,
      '所有候选模型均失败，已尝试：' + attempts.map(a => `${a.platform}/${a.model}(${a.status})`).join('、'),
      'routing_exhausted',
      attempts,
    )
  })

  return router
}

interface SseOutcome {
  ok: boolean
  sentAny: boolean
  promptTokens: number | null
  completionTokens: number | null
  error?: string
}

async function pipeSse(res: Response, upstream: import('node:stream').Readable, routedVia: string, stallMs: number): Promise<SseOutcome> {
  let sawDone = false
  let sawFinish = false
  let sentAny = false
  let usage: { prompt_tokens?: number; completion_tokens?: number } | null = null
  let errorText: string | undefined
  let pending = ''
  let headersSet = false
  let clientGone = false
  let stall: ReturnType<typeof setTimeout> | undefined

  // 客户端断开：立刻销毁上游流，停止为其继续支付 token
  const onResClose = () => {
    clientGone = !res.writableEnded
    upstream.destroy()
  }
  res.on('close', onResClose)

  const setHeaders = () => {
    if (headersSet) return
    headersSet = true
    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Routed-Via', routedVia)
    res.flushHeaders?.()
  }

  try {
    const armStall = () => {
      clearTimeout(stall)
      stall = setTimeout(() => upstream.destroy(new Error('上游流超时无数据（stall）')), stallMs)
    }
    armStall()
    for await (const chunk of upstream) {
      armStall()
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as unknown as string)
      setHeaders()
      sentAny = true
      res.write(buf)
      pending += buf.toString('utf8')
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue
        const data = trimmed.slice(5).trim()
        if (data === '[DONE]') {
          sawDone = true
          continue
        }
        try {
          const parsed = JSON.parse(data) as {
            usage?: { prompt_tokens?: number; completion_tokens?: number }
            choices?: { finish_reason?: string | null }[]
          }
          if (parsed.usage) usage = parsed.usage
          if (parsed.choices?.some(c => c.finish_reason)) sawFinish = true
        } catch {
          // 非 JSON data 行直接透传
        }
      }
    }
    if (pending.trim().startsWith('data:')) {
      const data = pending.trim().slice(5).trim()
      if (data === '[DONE]') sawDone = true
    }
    if (!sawDone && !sawFinish) errorText = '上游流异常结束'
    if (!sawDone && !sawFinish && sentAny) {
      try {
        res.write(`data: ${JSON.stringify({ error: { message: '上游流异常结束', type: 'upstream_stream_error' } })}\n\n`)
        res.write('data: [DONE]\n\n')
      } catch {
        // 客户端已断开
      }
    }
  } catch (err) {
    errorText = err instanceof Error ? err.message : String(err)
    if (sentAny) {
      try {
        res.write(`data: ${JSON.stringify({ error: { message: '上游流中断: ' + errorText, type: 'upstream_stream_error' } })}\n\n`)
        res.write('data: [DONE]\n\n')
      } catch {
        // 客户端已断开
      }
    }
  } finally {
    clearTimeout(stall)
    res.off('close', onResClose)
    if (sentAny || headersSet) res.end()
  }

  return {
    ok: clientGone || sawDone || sawFinish,
    sentAny,
    promptTokens: usage?.prompt_tokens ?? null,
    completionTokens: usage?.completion_tokens ?? null,
    error: errorText,
  }
}
