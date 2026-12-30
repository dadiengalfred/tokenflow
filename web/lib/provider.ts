import { tokenizer } from './protocol'
let state: { time: number; ready: boolean; build?: string }
export async function provider(force = false) {
  if (!force && state && Date.now() - state.time < 5000) return state
  try {
    const [health, props] = await Promise.all(
      ['health', 'props'].map(async (path) => {
        const res = await fetch('http://127.0.0.1:8091/' + path, {
          signal: AbortSignal.timeout(2000),
        })
        if (!res.ok) throw Error()
        return res.json()
      }),
    )
    const build = String(props.build_info).split('-')[1]
    if (
      health.status !== 'ok' ||
      process.env.TF_NO_MODEL === '1' ||
      !String(props.model_path).endsWith('model.gguf') ||
      !build ||
      !tokenizer.split('@')[1].startsWith(build)
    )
      throw Error()
    return (state = { time: Date.now(), ready: true, build: props.build_info })
  } catch {
    return (state = { time: Date.now(), ready: false })
  }
}
