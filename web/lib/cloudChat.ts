import type { Turn } from './browserModel'

export async function cloudReply(turns: Turn[], signal: AbortSignal, onText: (text:string) => void) {
  const messages = turns.slice(-11)
  const encoder = new TextEncoder()
  while (messages.length > 1 && (messages[1].content.length > 8000 ||
    encoder.encode(JSON.stringify(messages)).length > 24000)) messages.splice(0, 2)
  const res = await fetch('/api/chat', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-tokenflow': 'chat' },
    body: JSON.stringify({ messages }),
  })
  if (!res.ok || !res.body) throw Error(String(res.status))
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) throw Error('interrupted')
    const lines = (pending + chunk.value).split('\n')
    pending = lines.pop()!
    for (const line of lines) {
      const event = JSON.parse(line)
      if (event.done) return
      if (!signal.aborted && event.text) onText(event.text)
    }
  }
}
