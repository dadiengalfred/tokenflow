import type { NextApiRequest, NextApiResponse } from 'next'

export const config = { api: { bodyParser: { sizeLimit: '32kb' } }, maxDuration: 60 }

// These limits apply per warm instance. NVIDIA's quota is shared across instances.
let reset = 0
let count = 0
let active = 0
const hits = new Map<string, number>()

export default async function chat(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'POST') return void res.status(405).end()
  if (req.headers.host === '127.0.0.1:3064') return void res.status(403).end()
  const host = String(req.headers.host || '')
  const validVercelHost =
    Boolean(process.env.VERCEL) &&
    /^tokenflow(?:-[a-z0-9-]+)?\.vercel\.app$/.test(host)
  const origin = process.env.VERCEL
    ? (validVercelHost ? 'https://' + host : 'https://tokenflow-delta.vercel.app')
    : 'http://127.0.0.1:' + req.socket.localPort
  if ((!process.env.VERCEL && !host.startsWith('127.0.0.1:')) || req.headers.origin !== origin || req.headers['x-tokenflow'] !== 'chat' ||
      req.headers['content-type']?.split(';')[0] !== 'application/json')
    return void res.status(403).end()
  const key = process.env.NVIDIA_API_KEY
  if (!key) return void res.status(503).end()
  const turns = req.body?.messages
  if (!Array.isArray(turns) || !turns.length || turns.length > 11 || turns.length % 2 !== 1 ||
      turns.some((m, i) => m?.role !== (i % 2 ? 'assistant' : 'user') ||
        typeof m.content !== 'string' || !m.content.trim() || m.content.length > (i % 2 ? 8000 : 3000)))
    return void res.status(400).end()
  const messages = turns.map(({role, content}) => ({role, content}))
  if (Buffer.byteLength(JSON.stringify(messages)) > 24576) return void res.status(413).end()
  const ip = String(req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress)
  if (Date.now() >= reset) {
    hits.clear()
    count = 0
    reset = Date.now() + 60000
  }
  const n = hits.get(ip) || 0
  if (active >= 3 || count >= 20 || n >= 6) return void res.status(429).end()
  hits.set(ip, n + 1)
  count++
  active++
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 50000)
  res.once('close', () => ctl.abort())
  const requestedMax = Number(req.body?.maxTokens)
  const maxTokens =
    Number.isSafeInteger(requestedMax) && requestedMax >= 1 && requestedMax <= 1000
      ? requestedMax
      : 512
  try {
    const upstream = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST', redirect: 'error', signal: ctl.signal,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b',
        messages, stream: true, logprobs: true, stream_options: { include_usage: true }, max_tokens: maxTokens, temperature: 0.4,
        chat_template_kwargs: { enable_thinking: false },
      }),
    })
    if (!upstream.ok || !upstream.body) return void res.status(upstream.status === 429 ? 429 : 502).end()
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
    const decoder = new TextDecoder()
    let pending = ''
    let received = 0
    for await (const chunk of upstream.body as any) {
      pending += decoder.decode(chunk, {stream:true})
      const lines = pending.split('\n')
      pending = lines.pop()!
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') return void res.end('{"done":true}\n')
        const event = JSON.parse(data)
        if (event.error) throw Error()
        const records = event.choices?.[0]?.logprobs?.content
        const text = event.choices?.[0]?.delta?.content
        if (Array.isArray(records) && records.length > 0) {
          received += records.length
          res.write(JSON.stringify({ received }) + '\n')
        } else if (typeof text === 'string' && text) {
          received += 1
          res.write(JSON.stringify({ received }) + '\n')
        }
        const generated = event.usage?.completion_tokens
        if (Number.isSafeInteger(generated) && generated >= 0) {
          res.write(JSON.stringify({ generated }) + '\n')
        }
        if (typeof text === 'string' && text) res.write(JSON.stringify({text}) + '\n')
      }
    }
    throw Error()
  } catch {
    if (!res.destroyed) {
      if (!res.headersSent) res.status(502)
      res.end()
    }
  } finally {
    clearTimeout(timer)
    ctl.abort()
    active--
  }
}
