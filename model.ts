import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
export const model =
  '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
export {tokenizer} from './web/lib/protocol.ts'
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
async function call(path: string, data: object, signal?: AbortSignal) {
  const r = await fetch('http://127.0.0.1:8091/' + path, {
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
