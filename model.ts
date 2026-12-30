import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const model =
  '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
export { tokenizer } from './web/lib/protocol.ts'
export const sha = (x: string | Buffer) =>
  createHash('sha256').update(x).digest('hex')
export const defaultPrompt =
  'Write a short story about a lighthouse that dreams of sailing. Use four vivid sentences.'

export type Output = {
  ids: number[]
  text: string
  eof: boolean
  pieces?: string[]
}

export type CloudProviderConfig = {
  id: 'openai' | 'nvidia'
  label: string
  baseUrl: string
  apiKey: string
  modelName: string
  descriptor: string
  modelHash: string
}

export type CloudStreamSession = {
  provider: CloudProviderConfig
  nextBatch: (max: number, signal: AbortSignal) => Promise<Output>
  close: () => void
}

function readEnvFile(): Record<string, string> {
  const out: Record<string, string> = {}
  const candidates = [
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), 'web/.env.local'),
  ]
  for (const file of candidates) {
    if (!existsSync(file)) continue
    try {
      for (const raw of readFileSync(file, 'utf8').split('\n')) {
        const line = raw.trim()
        if (!line || line.startsWith('#') || !line.includes('=')) continue
        const idx = line.indexOf('=')
        const k = line.slice(0, idx).trim()
        const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '')
        if (k && !(k in out)) out[k] = v
      }
    } catch {}
  }
  return out
}

function envVar(name: string, fileEnv: Record<string, string>) {
  return process.env[name] || fileEnv[name] || ''
}

export function getCloudProviders(preferred = 'auto'): CloudProviderConfig[] {
  if (process.env.TF_NO_MODEL === '1' || preferred === 'qwen') return []
  const fileEnv = readEnvFile()
  const list: CloudProviderConfig[] = []

  const openaiKey = envVar('OPENAI_API_KEY', fileEnv)
  let openaiCfg: CloudProviderConfig | null = null
  if (openaiKey) {
    const modelName = envVar('OPENAI_MODEL', fileEnv) || 'gpt-4.1-mini'
    const baseUrl = (
      envVar('OPENAI_BASE_URL', fileEnv) || 'https://api.openai.com/v1'
    ).replace(/\/+$/, '')
    const descriptor = `cloud:openai:${modelName}`
    openaiCfg = {
      id: 'openai',
      label: `OpenAI · ${modelName}`,
      baseUrl,
      apiKey: openaiKey,
      modelName,
      descriptor,
      modelHash: sha(descriptor),
    }
  }

  const nvidiaKey = envVar('NVIDIA_API_KEY', fileEnv)
  let nvidiaCfg: CloudProviderConfig | null = null
  if (nvidiaKey) {
    const modelName =
      envVar('NVIDIA_MODEL', fileEnv) || 'nvidia/nemotron-3-ultra-550b-a55b'
    const baseUrl = (
      envVar('NVIDIA_BASE_URL', fileEnv) ||
      'https://integrate.api.nvidia.com/v1'
    ).replace(/\/+$/, '')
    const descriptor = `cloud:nvidia:${modelName}`
    nvidiaCfg = {
      id: 'nvidia',
      label: `NVIDIA · ${modelName.split('/').pop()}`,
      baseUrl,
      apiKey: nvidiaKey,
      modelName,
      descriptor,
      modelHash: sha(descriptor),
    }
  }

  if (preferred === 'nvidia') {
    if (nvidiaCfg) list.push(nvidiaCfg)
    if (openaiCfg) list.push(openaiCfg)
  } else {
    if (openaiCfg) list.push(openaiCfg)
    if (nvidiaCfg) list.push(nvidiaCfg)
  }

  return list
}

export function pieceId(piece: string): number {
  const digest = createHash('sha256').update(piece).digest()
  return (digest.readUInt32BE(0) % 151641) + 1
}

function splitPieces(chunk: string): string[] {
  if (!chunk) return []
  const raw = chunk.match(/\s*\S+|\s+/g) ?? []
  const out: string[] = []
  for (const seg of raw) {
    if (seg.length <= 10) {
      out.push(seg)
    } else {
      for (let i = 0; i < seg.length; i += 6) out.push(seg.slice(i, i + 6))
    }
  }
  return out
}

export function reconstructCloud(ids: number[], pieces: string[], text: string) {
  assert(
    ids.length > 0 &&
      ids.length === pieces.length &&
      pieces.join('') === text &&
      text.isWellFormed() &&
      !text.includes('\ufffd') &&
      text.length > 0 &&
      ids.every((id, idx) => id === pieceId(pieces[idx]) && id > 0 && id < 151643),
    'cloud token reconstruction failed',
  )
}

async function openProviderSSE(
  cfg: CloudProviderConfig,
  prompt: string,
  limit: number,
  signal?: AbortSignal,
): Promise<CloudStreamSession> {
  const ctl = new AbortController()
  const onAbort = () => ctl.abort()
  signal?.addEventListener('abort', onAbort, { once: true })

  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS || 30000)
  const connectSignal = AbortSignal.any([
    ctl.signal,
    AbortSignal.timeout(Math.min(timeoutMs, 15000)),
  ])

  const body: Record<string, unknown> = {
    model: cfg.modelName,
    stream: true,
    max_tokens: limit,
    temperature: 0.4,
    messages: [{ role: 'user', content: prompt }],
  }
  if (cfg.id === 'nvidia') {
    body.chat_template_kwargs = { enable_thinking: false }
  }

  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: connectSignal,
  })
  if (!res.ok || !res.body) {
    throw Error(`${cfg.id} http ${res.status}`)
  }

  const reader = res.body
    .pipeThrough(new TextDecoderStream('utf-8', { fatal: false }))
    .getReader()

  let pending = ''
  let streamEnded = false
  const queue: string[] = []

  async function pumpOnce(batchSignal?: AbortSignal): Promise<boolean> {
    if (streamEnded) return false
    const onBatchAbort = () => ctl.abort()
    batchSignal?.addEventListener('abort', onBatchAbort, { once: true })
    try {
      const { value, done } = await reader.read()
      if (done) {
        streamEnded = true
        return false
      }
      pending += value
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue
        const payload = trimmed.slice(5).trim()
        if (payload === '[DONE]') {
          streamEnded = true
          return false
        }
        try {
          const parsed = JSON.parse(payload)
          const delta = parsed?.choices?.[0]?.delta?.content
          if (typeof delta === 'string' && delta.length > 0) {
            for (const p of splitPieces(delta)) queue.push(p)
          }
          if (parsed?.choices?.[0]?.finish_reason) {
            streamEnded = true
          }
        } catch {}
      }
      return true
    } finally {
      batchSignal?.removeEventListener('abort', onBatchAbort)
    }
  }

  // Wait for first non-empty content piece before committing to this provider
  // so dead/empty/rate-limited streams cleanly fall back to the next provider.
  while (queue.length === 0 && !streamEnded) {
    const ok = await pumpOnce(connectSignal)
    if (!ok) break
  }
  if (queue.length === 0) {
    ctl.abort()
    throw Error(`${cfg.id} empty stream`)
  }

  return {
    provider: cfg,
    async nextBatch(max: number, batchSignal: AbortSignal): Promise<Output> {
      assert(max > 0 && max <= 25)
      while (queue.length < max && !streamEnded) {
        if (batchSignal.aborted) throw new DOMException('Aborted', 'AbortError')
        const ok = await pumpOnce(batchSignal)
        if (!ok) break
      }
      if (batchSignal.aborted) throw new DOMException('Aborted', 'AbortError')
      const pieces = queue.splice(0, max)
      const text = pieces.join('')
      const ids = pieces.map(pieceId)
      const eof = streamEnded && queue.length === 0
      if (pieces.length > 0) reconstructCloud(ids, pieces, text)
      return { ids, text, eof, pieces }
    },
    close() {
      ctl.abort()
      reader.cancel().catch(() => {})
      signal?.removeEventListener('abort', onAbort)
    },
  }
}

export async function connectCloudStream(
  prompt: string,
  limit: number,
  signal?: AbortSignal,
  preferred = 'auto',
): Promise<CloudStreamSession | null> {
  const providers = getCloudProviders(preferred)
  for (const cfg of providers) {
    try {
      const session = await openProviderSSE(cfg, prompt, limit, signal)
      console.log('PROVIDER', cfg.id, cfg.modelName)
      return session
    } catch (err) {
      console.log(
        'provider fallback from',
        cfg.id,
        err instanceof Error ? err.message : 'failed',
      )
    }
  }
  return null
}

// Local CPU llama-server Qwen2.5-0.5B fallback & pinned proof generator
async function call(pathName: string, data: object, signal?: AbortSignal) {
  const r = await fetch('http://127.0.0.1:8091/' + pathName, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(120000)])
      : AbortSignal.timeout(30000),
  })
  assert(r.ok)
  return r
}

export async function preflight() {
  assert.equal(sha(readFileSync('.review/model.gguf')), model)
  const props = await (await fetch('http://127.0.0.1:8091/props')).json()
  assert(String(props.model_path).endsWith('model.gguf'))
}

export async function reconstruct(ids: number[], text: string) {
  assert(
    ids.length > 0 &&
      ids.every((x) => Number.isSafeInteger(x) && x >= 0 && x < 151643),
  )
  const decoded = await (await call('detokenize', { tokens: ids })).json()
  assert(
    decoded.content === text &&
      text.isWellFormed() &&
      !text.includes('\ufffd') &&
      text.length > 0,
    'token reconstruction failed',
  )
}

const tokenCache = new Map<string, number[]>()

async function tokenizePrompt(template: string, signal: AbortSignal) {
  const cached = tokenCache.get(template)
  if (cached) return cached
  const input = await (
    await call(
      'tokenize',
      { content: template, add_special: false, parse_special: true },
      signal,
    )
  ).json()
  assert(Array.isArray(input.tokens))
  if (tokenCache.size >= 64) {
    const oldest = tokenCache.keys().next().value
    if (oldest !== undefined) tokenCache.delete(oldest)
  }
  tokenCache.set(template, input.tokens)
  return input.tokens
}

export async function generate(
  prompt: string,
  prior: number[],
  max: number,
  signal: AbortSignal,
): Promise<Output> {
  assert(
    max > 0 &&
      max <= 25 &&
      Buffer.byteLength(prompt) <= 512 &&
      !prompt.includes('<|'),
  )
  const template =
    '<|im_start|>user\n' + prompt + '<|im_end|>\n<|im_start|>assistant\n'
  const promptTokens = await tokenizePrompt(template, signal)
  const r = await call(
    'completion',
    {
      prompt: [...promptTokens, ...prior],
      n_predict: max,
      temperature: 0,
      stream: true,
      return_tokens: true,
      cache_prompt: true,
    },
    signal,
  )
  let pending = '',
    text = '',
    done = false,
    eof = false
  const ids: number[] = [],
    pieces: string[] = []
  for await (const chunk of r.body!.pipeThrough(
    new TextDecoderStream('utf-8', { fatal: true }),
  )) {
    pending += chunk
    const lines = pending.split('\n')
    pending = lines.pop()!
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const d = JSON.parse(line.slice(5))
      if (d.stop) {
        done = true
        eof = d.stop_type === 'eos'
        console.log('provider sampled', d.tokens_predicted, 'stop', d.stop_type)
        continue
      }
      assert(Array.isArray(d.tokens))
      for (const id of d.tokens)
        if (id !== 151645 && id !== 151643) ids.push(id)
      text += d.content
      if (d.tokens.length === 1 && d.tokens[0] < 151643) pieces.push(d.content)
      assert(ids.length <= max)
    }
  }
  assert(done && (eof || ids.length === max), 'incomplete stream')
  if (ids.length) await reconstruct(ids, text)
  else assert(!text && eof)
  assert(
    pieces.length === ids.length && pieces.join('') === text,
    'unaligned output',
  )
  return { ids, text, eof, pieces }
}

if (import.meta.main) {
  await preflight()
  const out = await generate(
    defaultPrompt,
    [],
    16,
    new AbortController().signal,
  )
  console.log(JSON.stringify(out))
}
