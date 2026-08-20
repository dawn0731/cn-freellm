import { Readable } from 'node:stream'
import type { PlatformDef } from './catalog.js'

export interface UpstreamFailure {
  ok: false
  status: number
  retryAfterMs?: number
  errorText: string
  abortedByClient?: boolean
}

export interface UpstreamSuccess {
  ok: true
  status: number
  json?: unknown
  stream?: Readable
}

export type UpstreamResult = UpstreamFailure | UpstreamSuccess

export interface UpstreamOptions {
  stream: boolean
  timeoutMs: number
  clientSignal?: AbortSignal
}

export async function callUpstream(
  platform: PlatformDef,
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
  opts: UpstreamOptions,
): Promise<UpstreamResult> {
  const payload: Record<string, unknown> = { ...body, model }
  if (opts.stream && platform.streamUsage) {
    payload.stream_options = { include_usage: true }
  }

  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(new Error('upstream timeout')), opts.timeoutMs)
  const onClientAbort = () => ac.abort(new Error('client aborted'))
  opts.clientSignal?.addEventListener('abort', onClientAbort, { once: true })

  try {
    const base = platform.baseUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: ac.signal,
    })

    if (!res.ok) {
      const ra = res.headers.get('retry-after')
      let errorText = ''
      try {
        errorText = (await res.text()).slice(0, 400)
      } catch {
        // ignore body read failure
      }
      return {
        ok: false,
        status: res.status,
        retryAfterMs: ra && /^\d+$/.test(ra) ? Number(ra) * 1000 : undefined,
        errorText: errorText || `HTTP ${res.status}`,
      }
    }

    if (opts.stream) {
      if (!res.body) return { ok: false, status: 502, errorText: '上游返回空响应体' }
      const stream = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream)
      return { ok: true, status: 200, stream }
    }

    const json = await res.json()
    return { ok: true, status: 200, json }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const abortedByClient = opts.clientSignal?.aborted === true && !msg.includes('upstream timeout')
    return { ok: false, status: 0, errorText: msg, abortedByClient }
  } finally {
    clearTimeout(timer)
    opts.clientSignal?.removeEventListener('abort', onClientAbort)
  }
}
