import { DiamondMark } from './DiamondMark'
import { PipelineRail } from './PipelineRail'
import { TelemetryGrid } from './TelemetryGrid'
import { cloudReply, type Usage } from '../lib/cloudChat'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { reply, type Turn } from '../lib/browserModel'
import { SessionSidebar, type HistoryItem } from './SessionSidebar'

const starters = [
  ['Build an app', 'Plan a habit tracker', 'Help me build a habit tracker in React. Start with a simple feature list and give me the code for the first screen.'],
  ['Explain a concept', 'How Stellar payments work', 'Explain how Stellar payment channels work using a simple example with a buyer and a seller.'],
  ['Write a message', 'Draft a product launch', 'Write a short launch announcement for an AI tool that helps students turn notes into quizzes.'],
  ['Plan a project', 'Map out a weekend build', 'Create a two day plan for building and testing a prototype with a small team. Include a checklist for the demo.'],
]

type Thread = { usage?: Usage; cloud?: boolean; id: string; turns: Turn[]; updated: number }
const storage = 'tokenflow.browserChats.v1'
const button =
  'rounded-full text-xs px-3 py-2 border border-white/15 hover:bg-white/10 disabled:opacity-40'

export function BrowserChat({
  proofs,
  openProof,
  blank,
}: {
  proofs: HistoryItem[]
  openProof: (id: string) => void
  blank: boolean
}) {
  const [threads, setThreads] = useState<Thread[]>([])
  const [id, setId] = useState('')
  const [input, setInput] = useState('')
  const [pending, setPending] = useState<Turn[]>([])
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [privateMode, setPrivate] = useState(false)
  const task = useRef<AbortController | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const current = threads.find((t) => t.id === id)
  const [useCloud, setCloud] = useState(true)
  // Old threads were promised device-only inference. Never upload their context.
  const cloud = current ? current.cloud === true : useCloud
  const name = cloud ? 'Nemotron 3 Ultra' : 'Qwen2.5'
  const [liveUsage, setLiveUsage] = useState<Usage>({})
  const busy = !!status
  const usage = busy ? liveUsage : current?.usage
  const messages = busy ? pending : current?.turns || []
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storage) || '[]')
      if (
        Array.isArray(saved) &&
        saved.every(
          (t) =>
            typeof t?.id === 'string' &&
            Array.isArray(t.turns) &&
            t.turns.length &&
            t.turns.every(
              (m) =>
                ['user', 'assistant'].includes(m?.role) &&
                typeof m.content === 'string',
            ),
        )
      ) {
        setThreads(saved)
        if (!blank && saved[0]?.cloud === true) setId(saved[0].id)
      }
    } catch {
      setPrivate(true)
    }
    return () => task.current?.abort()
  }, [blank])
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' })
  }, [pending, id])
  function save(next: Thread[]) {
    setThreads(next)
    try {
      localStorage.setItem(storage, JSON.stringify(next))
      setPrivate(false)
    } catch {
      setPrivate(true)
    }
  }
  function select(value: string) {
    if (task.current) return
    setCloud(true)
    setId(value)
    setError('')
    setInput('')
    box.current?.focus()
  }
  async function send() {
    if (task.current || !input.trim()) return
    if (input.includes('<|')) {
      setError('Remove the reserved model delimiter <| from your message.')
      return
    }
    const request = input.trim()
    const controller = new AbortController()
    task.current = controller
    const key = id || crypto.randomUUID()
    const next: Turn[] = [
      ...(current?.turns || []),
      { role: 'user', content: request },
    ]
    setInput('')
    setError('')
    let totals: Usage = {}
    setLiveUsage({})
    setStatus('Thinking…')
    setPending(next)
    let output = ''
    const result = (): Turn[] => [
      ...next,
      { role: 'assistant', content: output },
    ]
    try {
      const receive = (piece: string) => {
        output += piece
        setStatus('Responding…')
        setPending(result())
      }
      if (cloud) await cloudReply(next, controller.signal, receive, update => {
        totals = { ...totals, ...update }
        setLiveUsage(totals)
      })
      else await reply(next, controller.signal, setStatus, receive)
      if (!output && !controller.signal.aborted) throw Error('empty')
    } catch (e) {
      if (!controller.signal.aborted) {
        const reason = e instanceof Error ? e.message : ''
        setError(
          reason === 'length'
            ? 'Message too long. Try a shorter prompt.'
            : cloud
              ? reason === '429' ? 'Chat is busy. Please try again in a minute.'
                : reason === '503' ? 'NVIDIA is not configured. Select Qwen in a new chat to run locally.'
                : 'Nemotron could not finish. Please retry or start a new chat.'
            : reason === 'hash'
              ? 'Model integrity check failed. Retry to download again.'
              : reason === 'empty'
                ? 'Qwen returned no text. Please rephrase.'
                : 'Qwen could not finish. Check your connection, browser storage and available memory, then retry in a recent Chrome browser.',
        )
      }
    } finally {
      if (output) {
        save(
          [
            { id: key, cloud, usage: totals, turns: result(), updated: Date.now() },
            ...threads.filter((t) => t.id !== key),
          ].slice(0, 30),
        )
        setId(key)
      } else setInput(request)
      task.current = null
      setPending([])
      setStatus('')
      requestAnimationFrame(() => box.current?.focus())
    }
  }
  const history = threads.map((t) => ({
    id: t.id,
    prompt: t.turns[0].content,
    updated: t.updated,
    status: 'Saved',
    running: false,
    units: 0,
    generated: 0,
    budget: '',
    ack: '',
    refund: null,
    payout: null,
    hasReceipt: false,
    turnCount: t.turns.length,
  }))
  return (
    <div className="tf-shell min-h-[100dvh] lg:h-[100dvh] flex flex-col lg:flex-row lg:overflow-hidden">
      <SessionSidebar
        history={history}
        activeId={id}
        locked={busy}
        busy={busy}
        isHosted
        browserChat
        modelReady
        onNew={() => select('')}
        onSelect={select}
      />
      <div className="flex-1 min-w-0 p-2 sm:p-2.5 lg:h-full flex order-first lg:order-none">
        <main className="tf-canvas rounded-[20px] w-full flex flex-col h-[85dvh] lg:h-full lg:min-h-0 overflow-hidden">
          <header className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-white/10 text-xs">
            <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] border border-white/[0.11] font-mono text-zinc-200 min-w-0">
              <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full flex-none" />
               {!current && !busy ? (
                <select aria-label="Chat model" className="bg-transparent min-w-0 text-zinc-200" value={cloud ? 'cloud' : 'local'}
                  onChange={e => setCloud(e.target.value === 'cloud')}>
                  <option value="cloud">Nemotron 3 Ultra · NVIDIA</option>
                  <option value="local">Qwen2.5 · On device</option>
                </select>
              ) : name + (cloud ? ' · NVIDIA' : ' · On device')}
            </span>
            <span className="badge badge-ok">{busy ? 'Streaming' : current ? 'Chat' : 'Ready'}</span>
            </div>
            <div className="flex gap-3 items-center">
              <span className="hidden sm:inline-block border-b border-white pb-0.5">Dashboard</span>
              <Link href="/" className="text-zinc-400">Overview</Link>
              <Link href="/#verify" className="text-zinc-400">Verify</Link>
              {current && (
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm('Delete this conversation from this browser?')
                    ) {
                      save(threads.filter((t) => t.id !== id))
                      select('')
                    }
                  }}
                >
                  Delete chat
                </button>
              )}
            </div>
          </header>
          <div className="flex-1 overflow-y-auto min-h-0 p-5 lg:px-8">
            <div className="w-full mx-auto">
              {!messages.length && (
                <div className="text-center pt-1 sm:pt-8 lg:pt-[8vh]">
                  <h1 className="text-2xl sm:text-3xl font-semibold mb-3">How can I help?</h1>
                  <p className="text-sm text-zinc-400 max-w-md mx-auto">
                    {cloud ? 'NVIDIA processes your messages and recent context. No model download required.'
                      : 'Messages stay on this device. The first send downloads Qwen (491 MB).'}
                  </p>
                  <div className="grid grid-cols-2 gap-2 sm:gap-3 max-w-xl mx-auto mt-4 sm:mt-8">
                    {starters.map(([title, hint, prompt]) => (
                      <button type="button" key={title} disabled={busy}
                        className="tf-starter-card p-3 sm:p-4 text-left"
                        onClick={() => { setInput(prompt); box.current?.focus() }}>
                        <span className="block text-sm text-white font-medium">{title}</span>
                        <span className="block text-xs text-zinc-400 mt-1">{hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={
                    m.role === 'user'
                      ? 'my-6 ml-auto w-fit max-w-[85%] rounded-2xl border border-white/10 bg-white/[.075] px-4 py-3'
                      : 'my-6'
                  }
                >
                  {m.role === 'assistant' && (
                    <div className="flex items-center gap-2 font-mono text-xs text-zinc-400 mb-2"><DiamondMark />{name}</div>
                  )}
                  <div className="whitespace-pre-wrap break-words text-[15px] leading-7">
                    {m.content}
                  </div>
                </div>
              ))}
              <div ref={bottom} />
            </div>
          </div>
          <div className="px-4 pb-5 pt-2 w-full sm:px-8 border-t border-white/[0.07] mx-auto">
            {error && (
              <p role="alert" className="text-red-300 text-sm mb-3">
                {error}
              </p>
            )}
            <div className="tf-composer p-4">
              <textarea
                ref={box}
                className="w-full resize-none bg-transparent text-base outline-none"
                rows={3}
                maxLength={3000}
                value={input}
                readOnly={busy}
                placeholder={`Message ${name}…`}
                aria-label={`Message ${name}`}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault()
                    void send()
                  }
                }}
              />
              <div className="flex justify-between items-center gap-2">
                <span role="status" className="text-xs text-zinc-400">
                  {status || 'Enter to send · Shift + Enter for a new line'}
                </span>
                <button
                  className={'tf-send-btn' + (busy ? ' stop' : '')}
                  disabled={!busy && !input.trim()}
                  onClick={() => {
                    if (busy) {
                      task.current?.abort()
                      setStatus('Stopping…')
                    } else void send()
                  }}
                >
                  {busy ? 'Stop' : 'Send'}
                </button>
              </div>
            </div>
            <p className="text-xs mt-3 text-center text-zinc-500">
              {privateMode
                ? 'Browser storage unavailable. Chats may be lost on refresh.'
                : cloud ? 'Recent messages go to NVIDIA. Up to 30 chats saved in this browser.'
                : 'Last 30 chats saved on this device. Long chats use recent context.'}
            </p>
          </div>
        </main>
      </div>
      <aside
        className="tf-inspector w-full lg:w-[324px] xl:w-[344px] flex-none flex flex-col px-4 py-4 lg:h-full overflow-y-auto"
        aria-label="Live metering, verification and channel settlement"
      >
        <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-white/[0.07]">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500">
              Live Metering
            </div>
            <h2 className="text-[13.5px] font-semibold text-white truncate">
              Tokens &amp; Settlement
            </h2>
          </div>
          <span className="font-mono text-[10.5px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.09] text-zinc-300 whitespace-nowrap">
            Stellar Testnet
          </span>
        </div>

        <div className="space-y-4 flex-1">
          {/* 1. Pipeline Stepper */}
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.15em] text-zinc-500 mb-2">
              Channel State
            </div>
            <PipelineRail status="Ready" running={busy} hasReceipt={false} chatStreaming={busy} />
            <p className="mt-2 text-xs text-zinc-400">Chat only. No payment channel is open.</p>
          </div>
          <div>
            <h3 className="text-[10px] font-mono uppercase tracking-[0.15em] text-zinc-500 mb-2">Token Accounting</h3>
            <TelemetryGrid generated={!messages.length ? 0 : usage?.generated}
              received={!messages.length ? 0 : usage?.received} unit="test XLM" />
            <p className="mt-2 text-xs text-zinc-400">{cloud
              ? 'Latest reply. NVIDIA reports generated tokens at completion.'
              : 'Device chat does not report token usage.'}</p>
          </div>
          <div className="tf-inset p-3">
            <div className="flex justify-between text-[11px] font-mono text-zinc-400">
              <span className="uppercase tracking-wider">Escrow Meter</span><span>Inactive</span>
            </div>
            <div className="mt-2 h-2 rounded-full bg-white/[0.06]" />
            <p className="text-xs text-zinc-400 mt-2">No deposit or signed vouchers</p>
          </div>
          <div>
            <h3 className="text-[10px] font-mono uppercase tracking-[0.15em] text-zinc-500 mb-2">Verification &amp; Channel</h3>
            <p className="text-xs text-zinc-400 mb-2">Recorded Stellar testnet receipts</p>
        {proofs.map((r) => (
          <button
            key={r.id}
            className="tf-inset w-full text-left px-3 py-2 mb-2 text-xs hover:bg-white/10 disabled:opacity-40"
            disabled={busy}
            onClick={() => openProof(r.id)}
          >
            {r.prompt}
            <span className="block text-xs mt-1 text-emerald-300">
              View replay →
            </span>
          </button>
        ))}
          </div>
        </div>
      </aside>
    </div>
  )
}
