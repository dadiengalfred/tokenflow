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

export type LocalOutput = {
  cloud?: never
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
  provider: Omit<CloudProviderConfig, 'apiKey' | 'baseUrl'>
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
        const v = line
          .slice(idx + 1)
          .trim()
          .replace(/^["']|["']$/g, '')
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
  if (process.env.TF_NO_MODEL === '1' || !['auto', 'nvidia'].includes(preferred)) return []
  const fileEnv = readEnvFile()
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

  return nvidiaCfg ? [nvidiaCfg] : []
}

// One entry per sampled content token. The original bytes preserve BPE tokens
// which end partway through a Unicode scalar. Never invent numeric vocabulary IDs.
export type CloudOutput = {
  text: string
  pieces: string[]
  eof: boolean
  cloud: {
    bytes: number[][]
    offset: number
    completionTokens?: number
    emptyStop?: true
  }
  ids?: never
}
export type Output = LocalOutput | CloudOutput
export function outputUnits(o: Output) {
  return o.cloud ? o.cloud.bytes.length : o.ids.length
}

function decodeTokens(tokens: number[][], final: boolean) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const pieces = tokens.map((bytes) => {
    assert(Array.isArray(bytes) && bytes.length > 0 && bytes.length <= 4096)
    assert(bytes.every((x) => Number.isInteger(x) && x >= 0 && x <= 255))
    return decoder.decode(Uint8Array.from(bytes), { stream: true })
  })
  if (final) decoder.decode()
  return pieces
}

export function reconstructCloud(o: Output, previous: bigint) {
  assert(o.cloud && o.ids === undefined && typeof o.eof === 'boolean')
  const { bytes, offset, completionTokens } = o.cloud
  assert(Array.isArray(bytes) && bytes.length > 0 && bytes.length <= 25)
  assert(
    Number.isSafeInteger(offset) &&
      offset >= 0 &&
      BigInt(offset) * 10000n === previous,
  )
  assert(
    o.cloud.emptyStop === undefined || (o.eof && o.cloud.emptyStop === true),
  )
  assert.equal(
    completionTokens,
    o.eof ? offset + bytes.length + Number(!!o.cloud.emptyStop) : undefined,
  )
  const pieces = decodeTokens(bytes, true)
  assert.deepEqual(pieces, o.pieces)
  assert(o.text.length && o.text.isWellFormed() && !o.text.includes('\ufffd'))
  assert.equal(pieces.join(''), o.text)
}

async function* events(body: NonNullable<Response['body']>) {
  let pending = ''
  for await (const part of body.pipeThrough(
    new TextDecoderStream('utf-8', { fatal: true }),
  )) {
    pending += part
    assert(pending.length <= 2_000_000)
    let end
    while ((end = pending.indexOf('\n')) >= 0) {
      const line = pending.slice(0, end).trim()
      pending = pending.slice(end + 1)
      if (!line || line.startsWith(':')) continue
      assert(line.startsWith('data:'))
      const payload = line.slice(5).trim()
      if (payload === '[DONE]') return
      yield JSON.parse(payload)
    }
  }
  if (pending.trim() !== 'data: [DONE]')
    throw Error('truncated provider stream')
}

export async function openProviderSSE(
  cfg: CloudProviderConfig,
  prompt: string,
  limit: number,
  signal?: AbortSignal,
): Promise<CloudStreamSession> {
  assert(Number.isSafeInteger(limit) && limit > 0 && limit <= 1000)
  const ctl = new AbortController()
  const onAbort = () => ctl.abort()
  signal?.throwIfAborted()
  signal?.addEventListener('abort', onAbort, { once: true })
  const close = () => {
    ctl.abort()
    signal?.removeEventListener('abort', onAbort)
  }
  let timeout: ReturnType<typeof setTimeout>
  const timed = async <T>(fn: () => Promise<T>) => {
    timeout = setTimeout(onAbort, Number(process.env.LLM_TIMEOUT_MS || 30000))
    try {
      return await fn()
    } finally {
      clearTimeout(timeout)
    }
  }
  try {
    const res = await timed(() =>
      fetch(cfg.baseUrl + '/chat/completions', {
        method: 'POST',
        redirect: 'error',
        signal: ctl.signal,
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + cfg.apiKey,
        },
        body: JSON.stringify({
          model: cfg.modelName,
          stream: true,
          logprobs: true,
          stream_options: { include_usage: true },
          max_tokens: limit,
          temperature: 0.4,
          messages: [{ role: 'user', content: prompt }],
          ...(cfg.id === 'nvidia'
            ? { chat_template_kwargs: { enable_thinking: false } }
            : {}),
        }),
      }),
    )
    if (!res.ok || !res.body) throw Error('provider unavailable')
    const stream = events(res.body)
    const queue: number[][] = []
    let emptyStop = false
    let text = '',
      offset = 0,
      finished = false,
      done = false,
      usage: number | undefined
    let responseId = '',
      actualModel = ''
    async function pump() {
      ctl.signal.throwIfAborted()
      const item = await timed(() => stream.next())
      if (item.done) {
        assert(
          finished && usage === offset + queue.length + Number(emptyStop),
          'missing or inconsistent final usage',
        )
        assert.equal(decodeTokens(queue, true).join(''), text)
        done = true
        return
      }
      const d = item.value
      assert(
        !d.error &&
          typeof d.id === 'string' &&
          d.id &&
          typeof d.model === 'string',
      )
      responseId ||= d.id
      actualModel ||= d.model
      assert(d.id === responseId && d.model === actualModel)
      assert(
        actualModel === cfg.modelName ||
          (cfg.id === 'openai' &&
            actualModel.startsWith(cfg.modelName + '-') &&
            /^-\d{4}-\d{2}-\d{2}$/.test(
              actualModel.slice(cfg.modelName.length),
            )),
      )
      assert(Array.isArray(d.choices) && d.choices.length <= 1)
      if (d.choices.length) {
        const c = d.choices[0],
          delta = c.delta
        assert(
          !finished &&
            c.index === 0 &&
            delta &&
            !delta.refusal &&
            !delta.tool_calls &&
            !delta.function_call &&
            !delta.reasoning_content &&
            !delta.reasoning,
        )
        const content = delta.content ?? ''
        assert(typeof content === 'string')
        text += content
        assert(text.length <= limit * 4096)
        const records = c.logprobs?.content ?? []
        assert(
          Array.isArray(records) &&
            offset + queue.length + records.length <= limit,
        )
        for (const token of records) {
          assert(
            typeof token.token === 'string' && Number.isFinite(token.logprob),
          )
          // Nemotron can include a zero-content terminal sample in usage.
          // Only this exact last record can be excluded from delivered tokens.
          if (
            cfg.id === 'nvidia' &&
            c.finish_reason === 'stop' &&
            token === records.at(-1) &&
            token.token === '' &&
            token.bytes === null
          ) {
            emptyStop = true
            continue
          }
          assert(Array.isArray(token.bytes) && token.bytes.length > 0)
          queue.push(token.bytes)
        }
        if (c.finish_reason != null) {
          assert(['stop', 'length'].includes(c.finish_reason))
          finished = true
        }
      }
      if (d.usage != null) {
        const u = d.usage
        assert(
          finished &&
            usage === undefined &&
            Number.isSafeInteger(u.completion_tokens),
        )
        assert(
          u.completion_tokens === offset + queue.length + Number(emptyStop) &&
            u.completion_tokens <= limit,
        )
        for (const k of [
          'reasoning_tokens',
          'audio_tokens',
          'rejected_prediction_tokens',
        ])
          assert((u.completion_tokens_details?.[k] ?? 0) === 0)
        usage = u.completion_tokens
      }
    }
    // Wait for matching text and token evidence before choosing a provider.
    while (!done) {
      await pump()
      const decoded = decodeTokens(queue, false).join('')
      if (decoded && text.startsWith(decoded)) break
      assert(decoded.startsWith(text) || text.startsWith(decoded))
      if (finished && !queue.length) throw Error('no content token records')
    }
    assert(queue.length)
    const descriptor =
      'cloud:' + cfg.id + ':logprobs-v1:' + actualModel + ':' + sha(responseId)
    const provider = {
      id: cfg.id,
      label: cfg.label,
      modelName: actualModel,
      descriptor,
      modelHash: sha(descriptor),
    }
    return {
      provider,
      close,
      async nextBatch(max, batchSignal) {
        assert(Number.isSafeInteger(max) && max > 0 && max <= 25)
        batchSignal.addEventListener('abort', onAbort, { once: true })
        try {
          batchSignal.throwIfAborted()
          ctl.signal.throwIfAborted()
          // One-token lookahead keeps an exact-size final batch unsigned
          // until usage arrives. Chunks and token records may straddle events.
          while (
            !done &&
            (finished ||
              queue.length <= max ||
              offset + queue.length === limit ||
              decodeTokens(queue.slice(0, max), false).join('').length >
                text.length)
          )
            await pump()
          batchSignal.throwIfAborted()
          ctl.signal.throwIfAborted()
          const pieces = decodeTokens(queue.slice(0, max), false)
          let decoded = pieces.join('')
          assert(decoded && text.startsWith(decoded))
          const length = Buffer.byteLength(decoded)
          let size = 0,
            n = 0
          while (size < length) size += queue[n++].length
          while (n && size !== Buffer.byteLength(decoded)) {
            size -= queue[--n].length
            decoded = pieces.slice(0, n).join('')
          }
          assert(n > 0 && decoded && n <= max, 'unsafe UTF-8 boundary')
          const bytes = queue.splice(0, n)
          const eof = done && !queue.length
          const out: CloudOutput = {
            text: decoded,
            pieces: pieces.slice(0, n),
            eof,
            cloud: {
              offset,
              bytes,
              ...(eof ? { completionTokens: usage } : {}),
              ...(eof && emptyStop ? { emptyStop: true as const } : {}),
            },
          }
          reconstructCloud(out, BigInt(offset) * 10000n)
          text = text.slice(decoded.length)
          offset += n
          return out
        } catch (e) {
          close()
          throw e
        } finally {
          batchSignal.removeEventListener('abort', onAbort)
        }
      },
    }
  } catch (e) {
    close()
    throw e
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
    } catch {
      signal?.throwIfAborted()
      console.log('provider unavailable or missing token evidence', cfg.id)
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

// One piece per token. A token that ends partway through a character has an empty
// piece and the token that completes it carries the character. An unfinished
// character at the end is dropped, so it is never delivered or billed. The next
// batch samples it again.
async function completePrefix(sampled: number[], signal: AbortSignal) {
  const prefixes: string[] = await Promise.all(
    sampled.map(async (_, i) => {
      const tokens = sampled.slice(0, i + 1)
      return (await (await call('detokenize', { tokens }, signal)).json()).content
    }),
  )
  const pieces: string[] = []
  let text = '',
    size = 0
  for (const [i, decoded] of prefixes.entries()) {
    assert(typeof decoded === 'string')
    if (decoded.includes('\ufffd')) {
      pieces.push('')
      continue
    }
    assert(decoded.startsWith(text), 'unaligned output')
    pieces.push(decoded.slice(text.length))
    text = decoded
    size = i + 1
  }
  // A UTF-8 character has at most four bytes, so at most three tokens can wait.
  assert(sampled.length - size <= 3, 'invalid model text')
  return { ids: sampled.slice(0, size), pieces: pieces.slice(0, size), text }
}

export async function generate(
  prompt: string,
  prior: number[],
  max: number,
  signal: AbortSignal,
): Promise<LocalOutput> {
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
      // Streamed chunks omit the IDs of tokens that end partway through a
      // character. The single response always lists every sampled ID.
      stream: false,
      return_tokens: true,
      cache_prompt: true,
    },
    signal,
  )
  const d = await r.json()
  const eof = d.stop_type === 'eos'
  console.log('provider sampled', d.tokens_predicted, 'stop', d.stop_type)
  assert(Array.isArray(d.tokens) && typeof d.content === 'string')
  const sampled: number[] = d.tokens.filter(
    (id: number) => id !== 151645 && id !== 151643,
  )
  assert(
    sampled.length <= max && (eof || sampled.length === max),
    'incomplete response',
  )
  const { ids, text, pieces } = await completePrefix(sampled, signal)
  assert(d.content.startsWith(text), 'unaligned output')
  if (ids.length) await reconstruct(ids, text)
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
