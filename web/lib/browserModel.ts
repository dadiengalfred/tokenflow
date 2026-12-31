import type { Wllama } from '@wllama/wllama'
import type { Turn } from './cloudChat'

export type { Turn }
const modelUrl =
  'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf'
const modelBytes = 491400032
const digest =
  '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
let model: Wllama | undefined

async function load(signal: AbortSignal, status: (text: string) => void) {
  if (model) return model
  status('Loading Qwen…')
  const { Wllama } = await import('@wllama/wllama')
  const cache = await window.caches?.open('tf-qwen-v1').catch(() => undefined)
  const saved = await cache?.match(modelUrl)
  let blob: Blob
  if (saved) blob = await saved.blob()
  else {
    status('Downloading Qwen…')
    const res = await fetch(modelUrl, {
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (!res.ok || !res.body) throw Error('download')
    let size = 0
    const download = new Response(
      res.body.pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            size += chunk.byteLength
            if (size > modelBytes) throw Error('size')
            status(
              'Downloading Qwen · ' +
                Math.floor((100 * size) / modelBytes) +
                '%',
            )
            controller.enqueue(chunk)
          },
        }),
      ),
    )
    // Read from one stable file. A Blob assembled from thousands of
    // network fragments can fail random-access reads in the WASM worker.
    if (cache) {
      await cache.put(modelUrl, download)
      const file = await cache.match(modelUrl)
      if (!file) throw Error('cache')
      blob = await file.blob()
    } else {
      blob = new Blob([await download.arrayBuffer()])
    }
  }
  signal.throwIfAborted()
  status('Verifying Qwen…')
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  if (
    Array.from(new Uint8Array(hash), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('') !== digest
  ) {
    await cache?.delete(modelUrl)
    throw Error('hash')
  }
  signal.throwIfAborted()
  status('Starting Qwen…')
  const wasm = new URL('@wllama/wllama/esm/wasm/wllama.wasm', import.meta.url)
    .href
  const instance = new Wllama({ default: wasm }, { suppressNativeLog: true })
  try {
    await instance.loadModel([blob], {
      n_ctx: 4096,
      n_threads: 1,
      n_gpu_layers: 0,
      warmup: false,
    })
    model = instance
    return instance
  } catch (e) {
    await instance.exit().catch(() => {})
    throw e
  }
}

export async function reply(
  turns: Turn[],
  signal: AbortSignal,
  status: (s: string) => void,
  stream: (s: string) => void | Promise<void>,
) {
  const engine = await load(signal, status)
  signal.throwIfAborted()
  const history: Turn[] = []
  let available = 3300
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]
    const len =
      (await engine.tokenize(t.content, { parseSpecial: false })).length + 12
    signal.throwIfAborted()
    if (len > available) break
    available -= len
    history.unshift(t)
  }
  if (history[0]?.role === 'assistant') history.shift()
  if (!history.length) throw Error('length')
  status('Thinking…')
  // Pieces wait their turn, so a caller can hold them until a batch is signed.
  // If the caller fails, the model stops generating.
  const failed = new AbortController()
  let delivery = Promise.resolve()
  try {
    await engine.createChatCompletion({
      messages: [
        {
          role: 'system',
          content:
            'You are a helpful assistant. Answer clearly and concisely. Use conversation context for follow-up questions.',
        },
        ...history,
      ],
      stream: true,
      temperature: 0.4,
      max_tokens: 512,
      abortSignal: AbortSignal.any([signal, failed.signal]),
      onData(chunk) {
        const text = chunk.choices[0]?.delta?.content
        if (!text) return
        delivery = delivery.then(() => (signal.aborted ? undefined : stream(text)))
        delivery.catch(() => failed.abort())
      },
    })
  } finally {
    await delivery
  }
}
