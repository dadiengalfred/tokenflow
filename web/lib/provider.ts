import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { tokenizer } from './protocol'

type ProviderState = {
  time: number
  ready: boolean
  model: string
  build?: string
  fallbacks: string[]
}

let state: ProviderState | undefined

function readLocalEnv(): Record<string, string> {
  const out: Record<string, string> = {}
  const candidates = [
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '..', '.env.local'),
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

async function checkLocalQwen(): Promise<{ ok: boolean; build?: string }> {
  try {
    const [health, props] = await Promise.all(
      ['health', 'props'].map(async (p) => {
        const res = await fetch('http://127.0.0.1:8091/' + p, {
          signal: AbortSignal.timeout(1500),
        })
        if (!res.ok) throw Error()
        return res.json()
      }),
    )
    const build = String(props.build_info).split('-')[1]
    if (
      health.status !== 'ok' ||
      !String(props.model_path).endsWith('model.gguf') ||
      !build ||
      !tokenizer.split('@')[1].startsWith(build)
    )
      return { ok: false }
    return { ok: true, build: props.build_info }
  } catch {
    return { ok: false }
  }
}

export async function provider(force = false): Promise<ProviderState> {
  if (!force && state && Date.now() - state.time < 5000) return state
  if (process.env.TF_NO_MODEL === '1') {
    return (state = {
      time: Date.now(),
      ready: false,
      model: tokenizer.split('@')[0],
      fallbacks: [],
    })
  }

  const fileEnv = readLocalEnv()
  const get = (k: string) => process.env[k] || fileEnv[k] || ''

  const hasOpenAI = Boolean(get('OPENAI_API_KEY'))
  const openaiModel = get('OPENAI_MODEL') || 'gpt-4.1-mini'
  const hasNvidia = Boolean(get('NVIDIA_API_KEY'))
  const nvidiaModel = (get('NVIDIA_MODEL') || 'nvidia/nemotron-3-ultra-550b-a55b')
    .split('/')
    .pop()!
  const local = await checkLocalQwen()

  const chain: string[] = []
  if (hasOpenAI) chain.push(`OpenAI · ${openaiModel}`)
  if (hasNvidia) chain.push(`NVIDIA · ${nvidiaModel}`)
  if (local.ok) chain.push(tokenizer.split('@')[0])

  if (chain.length > 0) {
    const [primary, ...fallbacks] = chain
    const buildLabel =
      hasOpenAI
        ? fallbacks.length
          ? `OpenAI + ${fallbacks.length} fallback${fallbacks.length > 1 ? 's' : ''}`
          : 'OpenAI API'
        : hasNvidia
          ? fallbacks.length
            ? 'NVIDIA + local fallback'
            : 'NVIDIA NIM'
          : local.build
    return (state = {
      time: Date.now(),
      ready: true,
      model: primary,
      build: buildLabel,
      fallbacks,
    })
  }

  return (state = {
    time: Date.now(),
    ready: false,
    model: tokenizer.split('@')[0],
    fallbacks: [],
  })
}
