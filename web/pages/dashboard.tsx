import { useState, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { PipelineRail } from '../components/PipelineRail'
import { EscrowMeter } from '../components/EscrowMeter'
import { TelemetryGrid } from '../components/TelemetryGrid'
import { ReceiptCard } from '../components/ReceiptCard'
import { SessionSidebar, type HistoryItem } from '../components/SessionSidebar'
import recorded from '../lib/recorded-data.json'

const PRESETS = [
  {
    label: 'Lighthouse poem',
    text: 'Write a lyrical ten-line poem about a lighthouse that dreams of sailing past the moon.',
  },
  {
    label: 'Payment channel',
    text: 'Explain in four crisp sentences how cumulative off-chain payment vouchers settle on Stellar Soroban.',
  },
  {
    label: 'Streaming haiku',
    text: 'Write three short haikus about deterministic software that stops safely mid-stream.',
  },
] as const

const ENCODER = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
const EXPLORER = 'https://stellar.expert/explorer/testnet/'

type RecordedRun = (typeof recorded.runs)[keyof typeof recorded.runs]
const RECORDED_ORDER: Array<keyof typeof recorded.runs> = ['story', 'cut', 'watch']

function xlmFromStroops(stroops: string | number) {
  const v = BigInt(stroops)
  const whole = v / 10_000_000n
  const frac = String(v % 10_000_000n)
    .padStart(7, '0')
    .replace(/0{1,4}$/, '')
  return `${whole}.${frac}`
}

function buildRecordedSession(run: RecordedRun) {
  return {
    id: run.id,
    mode: run.mode,
    prompt: run.prompt,
    budget: '1.000',
    status: 'Confirmed',
    running: false,
    cancel: false,
    settling: false,
    generated: run.generated,
    n: run.generated,
    units: run.acknowledged,
    unacknowledged: run.unacknowledged,
    signed: run.payout,
    ack: run.payout,
    text: run.batches.map((b) => b.text).join(''),
    channel: run.channel,
    channelUrl: EXPLORER + 'contract/' + run.channel,
    receipt: {
      payout: run.payout,
      refund: run.refund,
      fees: run.fees,
      tx: run.transactions.map((t) => ({
        id: t.id,
        ledger: t.ledger,
        url: EXPLORER + 'tx/' + t.id,
      })),
    },
  }
}

const HOSTED_HISTORY: HistoryItem[] = RECORDED_ORDER.map((k, idx) => {
  const run = recorded.runs[k]
  return {
    id: run.id,
    prompt: run.title,
    budget: '1.000',
    status: 'Confirmed',
    running: false,
    units: run.acknowledged,
    generated: run.generated,
    ack: run.payout,
    payout: run.payout,
    refund: run.refund,
    updated: Date.UTC(2026, 11, 30, 0, 50 - idx * 7),
    hasReceipt: true,
  }
})

const HOSTED_INFO = {
  network: 'Stellar Testnet',
  currency: 'test XLM',
  model: recorded.runs.story.model,
  ready: true,
  build: 'verified-replay',
  deposit: '1.000',
  price: '0.001',
  maxBatch: 25,
  firstBatch: 6,
  promptBytes: 512,
}

function sessionSignature(d: any) {
  if (!d) return ''
  const txLen = d.receipt?.tx?.length ?? 0
  const histSig = Array.isArray(d.history)
    ? d.history
        .map((h: HistoryItem) => `${h.id}:${h.status}:${h.units}:${h.hasReceipt ? 1 : 0}`)
        .join(',')
    : ''
  return [
    d.id ?? '',
    d.status ?? '',
    d.running ? '1' : '0',
    d.cancel ? '1' : '0',
    d.settling ? '1' : '0',
    d.generated ?? '',
    d.n ?? '',
    d.units ?? '',
    d.unacknowledged ?? '',
    d.signed ?? '',
    d.ack ?? '',
    d.text?.length ?? 0,
    d.channel ?? '',
    txLen,
    d.receipt?.payout ?? '',
    histSig,
  ].join('|')
}

function statusBadgeTone(status: string, hasReceipt: boolean) {
  if (hasReceipt || status === 'Confirmed' || status === 'Ready') return 'badge-ok'
  if (status === 'Unknown' || status === 'Refund pending' || status === 'Stopped')
    return 'badge-warn'
  if (status.includes('stopped')) return 'badge-danger'
  return ''
}

export default function DashboardPage() {
  const router = useRouter()
  const [envMode, setEnvMode] = useState<'detecting' | 'local' | 'hosted'>('detecting')
  const [s, setSession] = useState<any>({})
  const [info, setInfo] = useState<any>(undefined)
  const [error, setError] = useState('')
  const [prompt, setPrompt] = useState('')
  const [budget, setBudget] = useState('1.000')
  const [busy, setBusy] = useState(false)
  const [selectedRunKey, setSelectedRunKey] = useState<keyof typeof recorded.runs>('story')

  const posting = useRef(false)
  const sequence = useRef(0)
  const initialized = useRef(false)
  const lastHydratedId = useRef<string | undefined>(undefined)
  const lastSig = useRef('')
  const runningRef = useRef(false)
  const defaultDepositRef = useRef('1.000')
  const replayCancelRef = useRef(false)
  const replayTimers = useRef<Array<ReturnType<typeof setTimeout>>>([])

  const clearReplayTimers = useCallback(() => {
    for (const t of replayTimers.current) clearTimeout(t)
    replayTimers.current = []
  }, [])

  // Detect local supervised API vs hosted Vercel replay mode
  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const r = await fetch('/api/info', {
          headers: { 'x-tokenflow': 'local' },
          cache: 'no-store',
          signal: AbortSignal.timeout(2500),
        })
        if (!active) return
        if (r.ok) {
          const data = await r.json()
          defaultDepositRef.current = data.deposit
          setInfo(data)
          if (!initialized.current) {
            initialized.current = true
            setBudget((old) => old || data.deposit)
          }
          setEnvMode('local')
          return
        }
      } catch {}
      if (!active) return
      setInfo(HOSTED_INFO)
      setEnvMode('hosted')
      const qRun = typeof router.query.run === 'string' ? router.query.run : 'story'
      const key: keyof typeof recorded.runs =
        qRun === 'cut' || qRun === 'watch' ? qRun : 'story'
      setSelectedRunKey(key)
      const initial = buildRecordedSession(recorded.runs[key])
      setSession({ ...initial, history: HOSTED_HISTORY })
      setPrompt(initial.prompt)
      setBudget('1.000')
    })()
    return () => {
      active = false
    }
  }, [router.query.run])

  // Local mode API polling
  const fetchInfo = useCallback(async () => {
    try {
      const r = await fetch('/api/info', {
        headers: { 'x-tokenflow': 'local' },
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      })
      if (!r.ok) throw Error()
      const data = await r.json()
      defaultDepositRef.current = data.deposit
      setInfo((prev: any) =>
        prev &&
        prev.ready === data.ready &&
        prev.build === data.build &&
        prev.deposit === data.deposit
          ? prev
          : data,
      )
    } catch {
      setInfo(null)
    }
  }, [])

  const callLocal = useCallback(
    async (
      action?: string,
      opts?: { prompt?: string; budget?: string; sessionId?: string },
    ) => {
      if (posting.current) return
      const seq = ++sequence.current
      if (action) {
        posting.current = true
        setBusy(true)
        setError('')
      }
      try {
        const r = await fetch('/api/session', {
          method: action ? 'POST' : 'GET',
          headers: { 'content-type': 'application/json', 'x-tokenflow': 'local' },
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
          body: action
            ? JSON.stringify({
                action,
                prompt: opts?.prompt ?? '',
                mode: 'qwen',
                budget: opts?.budget ?? '',
                sessionId: opts?.sessionId,
              })
            : undefined,
        })
        if (seq !== sequence.current) return
        if (!r.ok)
          throw Error(
            r.status === 503
              ? 'Local model unavailable. Check the model server.'
              : r.status === 400
                ? 'Use a short prompt and a cap within the displayed limits.'
                : r.status === 409
                  ? 'Another session is active or still settling.'
                  : 'Session unavailable. Check the original run before retrying.',
          )
        const data = await r.json()
        if (seq !== sequence.current) return
        if (action || data.running) setError('')
        runningRef.current = Boolean(data.running)
        const sig = sessionSignature(data)
        if (sig !== lastSig.current) {
          lastSig.current = sig
          setSession(data)
        }
      } catch (e) {
        if (seq === sequence.current)
          setError(e instanceof Error ? e.message : 'Connection lost.')
      } finally {
        if (action) {
          posting.current = false
          setBusy(false)
        }
      }
    },
    [],
  )

  useEffect(() => {
    if (envMode !== 'local') return
    let done = false
    let timer: ReturnType<typeof setTimeout>

    const schedule = () => {
      if (done) return
      const delay = document.hidden ? 4000 : runningRef.current ? 200 : 1200
      timer = setTimeout(poll, delay)
    }

    const poll = async () => {
      if (!document.hidden || runningRef.current) {
        await callLocal()
      }
      schedule()
    }

    const onVisibility = () => {
      if (!document.hidden) {
        clearTimeout(timer)
        poll()
      }
    }

    poll()
    const infoInterval = setInterval(fetchInfo, 10000)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      done = true
      clearTimeout(timer)
      clearInterval(infoInterval)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [envMode, callLocal, fetchInfo])

  useEffect(() => {
    if (envMode !== 'local') return
    if (s.id === lastHydratedId.current) return
    lastHydratedId.current = s.id
    if (s.id) {
      setPrompt(s.prompt ?? '')
      setBudget(s.budget ?? defaultDepositRef.current)
      initialized.current = true
    } else {
      setPrompt('')
      setBudget(defaultDepositRef.current)
    }
  }, [envMode, s.id, s.prompt, s.budget])

  useEffect(() => () => clearReplayTimers(), [clearReplayTimers])

  // Hosted interactive replay engine (plays back real verified testnet batches)
  const startHostedReplay = useCallback(
    (runKey: keyof typeof recorded.runs) => {
      clearReplayTimers()
      replayCancelRef.current = false
      const run = recorded.runs[runKey]
      setSelectedRunKey(runKey)
      setPrompt(run.prompt)
      setBudget('1.000')
      setError('')

      const steps: Array<{ delay: number; fn: () => void }> = []
      let t = 0
      const push = (ms: number, fn: () => void) => {
        t += ms
        steps.push({ delay: t, fn })
      }

      setSession({
        id: run.id,
        mode: run.mode,
        prompt: run.prompt,
        budget: '1.000',
        status: 'Funding',
        running: true,
        cancel: false,
        settling: false,
        generated: 0,
        n: 0,
        units: 0,
        unacknowledged: 0,
        signed: '0.000',
        ack: '0.000',
        text: '',
        channel: null,
        channelUrl: null,
        receipt: null,
        history: HOSTED_HISTORY,
      })

      push(450, () =>
        setSession((prev: any) => ({
          ...prev,
          status: 'Opening channel',
          channel: run.channel,
          channelUrl: EXPLORER + 'contract/' + run.channel,
        })),
      )

      push(450, () =>
        setSession((prev: any) => ({ ...prev, status: 'Generating' })),
      )

      let genSoFar = 0
      let ackSoFar = 0
      let textSoFar = ''

      for (const batch of run.batches) {
        const pieces =
          batch.pieces.length > 0
            ? batch.pieces
            : Array.from(batch.text).reduce<string[]>((acc, ch, idx) => {
                const slot = Math.floor(idx / 5)
                acc[slot] = (acc[slot] || '') + ch
                return acc
              }, [])

        const batchStartGen = genSoFar
        genSoFar += batch.units
        const targetGen = genSoFar

        push(260, () =>
          setSession((prev: any) =>
            replayCancelRef.current
              ? prev
              : { ...prev, status: 'Receiving', generated: targetGen },
          ),
        )

        pieces.forEach((piece, idx) => {
          textSoFar += piece
          const snapText = textSoFar
          const snapN = Math.min(
            targetGen,
            batchStartGen + Math.ceil(((idx + 1) / pieces.length) * batch.units),
          )
          const snapUnack = Math.max(0, snapN - ackSoFar)
          push(45, () =>
            setSession((prev: any) =>
              replayCancelRef.current
                ? prev
                : {
                    ...prev,
                    status: 'Receiving',
                    text: snapText,
                    n: snapN,
                    unacknowledged: snapUnack,
                  },
            ),
          )
        })

        if (batch.paid) {
          ackSoFar += batch.units
          const snapAck = ackSoFar
          const amtXlm = xlmFromStroops(batch.amount)
          push(220, () =>
            setSession((prev: any) =>
              replayCancelRef.current ? prev : { ...prev, status: 'Awaiting ACK' },
            ),
          )
          push(260, () =>
            setSession((prev: any) =>
              replayCancelRef.current
                ? prev
                : {
                    ...prev,
                    status: 'Generating',
                    units: snapAck,
                    unacknowledged: Math.max(0, prev.n - snapAck),
                    signed: amtXlm,
                    ack: amtXlm,
                  },
            ),
          )
        } else {
          push(280, () =>
            setSession((prev: any) =>
              replayCancelRef.current
                ? prev
                : { ...prev, status: 'Stopped', cancel: true },
            ),
          )
        }
      }

      push(450, () =>
        setSession((prev: any) =>
          replayCancelRef.current
            ? prev
            : { ...prev, status: 'Settling', settling: true },
        ),
      )

      push(650, () => {
        if (replayCancelRef.current) return
        setSession({ ...buildRecordedSession(run), history: HOSTED_HISTORY })
      })

      for (const step of steps) {
        replayTimers.current.push(setTimeout(step.fn, step.delay))
      }
    },
    [clearReplayTimers],
  )

  const stopHostedReplay = useCallback(() => {
    replayCancelRef.current = true
    clearReplayTimers()
    const run = recorded.runs[selectedRunKey]
    setSession((prev: any) => ({
      ...prev,
      running: false,
      cancel: true,
      settling: false,
      status: 'Stopped',
      receipt: buildRecordedSession(run).receipt,
    }))
  }, [clearReplayTimers, selectedRunKey])

  const isHosted = envMode === 'hosted'
  const locked = isHosted
    ? Boolean(s.running)
    : Boolean(s.running || (s.id && !s.receipt))
  const promptSize = ENCODER ? ENCODER.encode(prompt).length : prompt.length
  const maxBytes = info?.promptBytes ?? 512
  const valid = isHosted
    ? true
    : Boolean(info?.ready) && Boolean(prompt.trim()) && promptSize <= maxBytes
  const unit = info?.currency
  const status = s.status || (envMode === 'detecting' ? 'Connecting' : 'Ready')
  const badgeTone = statusBadgeTone(status, Boolean(s.receipt))
  const history: HistoryItem[] = isHosted
    ? HOSTED_HISTORY
    : Array.isArray(s.history)
      ? s.history
      : []

  const handleAction = () => {
    if (isHosted) {
      if (s.running) stopHostedReplay()
      else startHostedReplay(selectedRunKey)
      return
    }
    const action = s.running ? 'stop' : locked ? 'resume' : 'start'
    callLocal(action, { prompt, budget })
  }

  const handleNewChat = useCallback(() => {
    if (isHosted) {
      clearReplayTimers()
      replayCancelRef.current = true
      setSession({ status: 'Ready', history: HOSTED_HISTORY })
      setPrompt(recorded.runs[selectedRunKey].prompt)
      setBudget('1.000')
      return
    }
    callLocal('new')
  }, [isHosted, clearReplayTimers, selectedRunKey, callLocal])

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      if (isHosted) {
        clearReplayTimers()
        replayCancelRef.current = true
        const matchKey = RECORDED_ORDER.find((k) => recorded.runs[k].id === sessionId)
        if (!matchKey) return
        setSelectedRunKey(matchKey)
        const next = buildRecordedSession(recorded.runs[matchKey])
        setSession({ ...next, history: HOSTED_HISTORY })
        setPrompt(next.prompt)
        setBudget('1.000')
        return
      }
      callLocal('select', { sessionId })
    },
    [isHosted, clearReplayTimers, callLocal],
  )

  return (
    <div className="min-h-[100dvh] flex flex-col">
      {/* Topbar */}
      <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#08090a]/85 backdrop-blur-md">
        <div className="max-w-[1360px] mx-auto px-5 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link href="/" className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex-none">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M2.5 4.25h11M2.5 8h7.5M2.5 11.75h4.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <circle cx="12.5" cy="10.75" r="2.25" fill="currentColor" />
                </svg>
              </div>
              <strong className="text-[15px] font-semibold tracking-tight text-zinc-100">
                TokenFlow
              </strong>
            </Link>
            <span className="hidden sm:inline text-zinc-600 font-mono text-xs">/</span>
            <span className="hidden sm:inline text-xs font-mono text-zinc-400 truncate">
              {isHosted ? 'Hosted Verified Replay' : 'Supervised Local Session'}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 bg-white/[0.04] border border-white/[0.09] hover:bg-white/[0.08] hover:text-zinc-100 transition-colors"
            >
              ← Overview &amp; Proofs
            </Link>
            <span className="badge uppercase">
              <span
                className={
                  'w-1.5 h-1.5 rounded-full ' +
                  (info?.ready ? 'bg-emerald-400' : 'bg-amber-400')
                }
              />
              {info?.network || 'Connecting'}
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-[1360px] w-full mx-auto px-5 sm:px-6 pt-7 pb-14 flex-1">
        {/* Hosted Replay Transparency Banner */}
        {isHosted ? (
          <div className="mb-5 px-4 py-3 rounded-xl bg-emerald-500/[0.08] border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="text-zinc-200 leading-relaxed">
              <strong className="font-mono uppercase tracking-wider text-emerald-300 mr-2">
                Hosted Replay Mode
              </strong>
              Replaying real, cryptographically verified Stellar Testnet sessions with actual
              on-chain hashes — zero simulated balances and no public server signing keys. Run
              locally on <code className="font-mono text-emerald-300">127.0.0.1:3064</code> for
              live custom Qwen2.5 prompts.
            </div>
            <Link
              href="/#verify"
              className="font-mono text-emerald-400 hover:text-emerald-300 whitespace-nowrap"
            >
              Run locally →
            </Link>
          </div>
        ) : null}

        {/* Hero Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
          <div>
            <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-widest text-emerald-400 mb-2">
              <span>Batch-Acknowledged Inference</span>
              {s.id ? (
                <span className="text-zinc-500">· Run {s.id.slice(0, 8)}</span>
              ) : (
                <span className="text-zinc-500">· Fresh Session</span>
              )}
            </div>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-zinc-100 leading-tight">
              Pay for the output you accept.
            </h1>
          </div>
          {info ? (
            <p className="text-sm text-zinc-400 max-w-md md:text-right leading-relaxed">
              First check at <span className="font-mono text-zinc-200">{info.firstBatch}</span> tokens,
              then batches up to <span className="font-mono text-zinc-200">{info.maxBatch}</span>.
              Only acknowledged output settles on chain.
            </p>
          ) : null}
        </div>

        {/* Settlement Pipeline */}
        <PipelineRail
          status={status}
          running={Boolean(s.running)}
          hasReceipt={Boolean(s.receipt)}
        />

        {/* 3-Column Workbench: History Rail | Session Setup | Live Response Console */}
        <section className="grid xl:grid-cols-[256px_352px_minmax(0,1fr)] lg:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
          {/* Session History Sidebar */}
          <div className="lg:col-span-2 xl:col-span-1">
            <SessionSidebar
              history={history}
              activeId={s.id}
              locked={locked}
              busy={busy}
              onNew={handleNewChat}
              onSelect={handleSelectSession}
            />
          </div>

          {/* Session Setup Control Panel */}
          <article className="tf-panel p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-white/[0.08]">
              <h2 className="text-sm font-mono uppercase tracking-wider text-zinc-200 font-semibold">
                {isHosted ? 'Verified run setup' : 'Session setup'}
              </h2>
              {s.id ? (
                <small className="font-mono text-[11px] text-zinc-400">
                  Run {s.id.slice(0, 8)} · {s.budget} {unit} cap
                </small>
              ) : null}
            </div>

            {/* Model Provider Status Card */}
            <div className="tf-inset p-3.5 my-4">
              <div className="flex items-center justify-between gap-2 mb-1">
                <small className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                  {isHosted ? 'Recorded inference model' : 'Local model'}
                </small>
                <small
                  role="status"
                  className={
                    'inline-flex items-center gap-1.5 text-[11px] font-mono ' +
                    (info?.ready
                      ? 'text-emerald-400'
                      : info === undefined
                        ? 'text-zinc-400'
                        : 'text-amber-400')
                  }
                >
                  <span
                    className={
                      'w-1.5 h-1.5 rounded-full ' +
                      (info?.ready
                        ? 'bg-emerald-400'
                        : info === undefined
                          ? 'bg-zinc-500'
                          : 'bg-amber-400')
                    }
                  />
                  {isHosted
                    ? 'Verified Archive'
                    : info?.ready
                      ? 'Online · ' + info.build
                      : info === undefined
                        ? 'Connecting…'
                        : 'Model unavailable'}
                </small>
              </div>
              <div className="text-sm font-mono font-medium text-zinc-100 break-words">
                {isHosted ? recorded.runs[selectedRunKey].model : info?.model || '—'}
              </div>
            </div>

            <fieldset disabled={locked || busy || isHosted} className="space-y-4">
              <label className="block">
                <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                  <span>Prompt</span>
                  <span
                    className={
                      'font-mono text-[11px] tf-num ' +
                      (promptSize > maxBytes ? 'text-red-400' : 'text-zinc-500')
                    }
                  >
                    {promptSize}/{maxBytes} B
                  </span>
                </div>
                <textarea
                  className="tf-field resize-y min-h-[104px]"
                  rows={4}
                  maxLength={info?.promptBytes}
                  value={prompt}
                  placeholder="Enter your prompt or pick a preset below"
                  onChange={(e) => setPrompt(e.target.value)}
                />
              </label>

              {isHosted ? (
                <div className="flex flex-wrap gap-1.5" aria-label="Verified testnet runs">
                  {RECORDED_ORDER.map((key) => {
                    const active = selectedRunKey === key
                    return (
                      <span
                        key={key}
                        role="button"
                        tabIndex={locked ? -1 : 0}
                        className={
                          'chip ' +
                          (active ? '!border-emerald-500/45 !bg-emerald-500/15 !text-emerald-300 ' : '') +
                          (locked ? 'chip-disabled' : '')
                        }
                        onClick={() => {
                          if (!locked) handleSelectSession(recorded.runs[key].id)
                        }}
                        onKeyDown={(e) => {
                          if ((e.key === 'Enter' || e.key === ' ') && !locked) {
                            e.preventDefault()
                            handleSelectSession(recorded.runs[key].id)
                          }
                        }}
                      >
                        {key === 'story'
                          ? 'Story (0.050 XLM)'
                          : key === 'cut'
                            ? 'Early cut (0.025 XLM)'
                            : 'Offline watcher (0.075 XLM)'}
                      </span>
                    )
                  })}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5" aria-label="Prompt presets">
                  {PRESETS.map((preset) => (
                    <span
                      key={preset.label}
                      role="button"
                      tabIndex={locked || busy ? -1 : 0}
                      className={'chip' + (locked || busy ? ' chip-disabled' : '')}
                      onClick={() => {
                        if (!locked && !busy) setPrompt(preset.text)
                      }}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && !locked && !busy) {
                          e.preventDefault()
                          setPrompt(preset.text)
                        }
                      }}
                    >
                      {preset.label}
                    </span>
                  ))}
                </div>
              )}

              <label className="block">
                <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                  <span>Spend cap · {unit}</span>
                  <span className="font-mono text-[11px] text-zinc-500">
                    0.001 – {info?.deposit || '1.000'}
                  </span>
                </div>
                <input
                  className="tf-field font-mono tf-num"
                  inputMode="decimal"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </label>
            </fieldset>

            {info ? (
              <p className="text-xs my-4 text-zinc-400 leading-relaxed border-l-2 border-white/10 pl-3">
                Deposit <span className="font-mono text-zinc-200">{info.deposit} {unit}</span>.
                Automatically sign verified batches at{' '}
                <span className="font-mono text-zinc-200">{info.price} {unit}</span> per output token.
                Network fees are separate and can exceed the deposit.
              </p>
            ) : null}

            <button
              type="button"
              className={`tf-btn${s.running ? ' stop' : ''}`}
              disabled={
                isHosted
                  ? false
                  : busy ||
                    !s.status ||
                    (!locked && !valid) ||
                    Boolean(s.running && (s.cancel || s.settling))
              }
              onClick={handleAction}
            >
              {isHosted
                ? s.running
                  ? 'Stop replay & show receipt'
                  : 'Replay verified run live'
                : busy
                  ? 'Checking…'
                  : s.running
                    ? s.settling
                      ? 'Checking settlement…'
                      : s.cancel
                        ? 'Stopping…'
                        : 'Cancel output & settle'
                    : locked
                      ? 'Reconcile original run'
                      : 'Fund & start'}
            </button>

            {error ? (
              <p
                role="alert"
                className="mt-4 px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 leading-relaxed"
              >
                {error}
              </p>
            ) : null}
          </article>

          {/* Right Live Stream & Settlement Console */}
          <article className="tf-panel-elevated p-5 sm:p-6 flex flex-col min-w-0">
            <div className="flex flex-wrap gap-2 justify-between items-center pb-3.5 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <h2 className="text-sm font-mono uppercase tracking-wider text-zinc-200 font-semibold">
                  Model response
                </h2>
                {s.running ? (
                  <span className="text-[11px] font-mono text-emerald-400">
                    {isHosted ? 'replaying verified stream' : 'live stream'}
                  </span>
                ) : s.receipt ? (
                  <span
                    role="button"
                    tabIndex={busy ? -1 : 0}
                    className="chip"
                    onClick={() => {
                      if (!busy) handleNewChat()
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !busy) {
                        e.preventDefault()
                        handleNewChat()
                      }
                    }}
                  >
                    {isHosted ? '+ Switch / replay run' : '+ Start new chat'}
                  </span>
                ) : null}
              </div>
              <span role="status" className={`badge ${badgeTone}`}>
                {status}
              </span>
            </div>

            {/* Stream Output Terminal */}
            <div className="my-4 rounded-xl bg-[#07080a] border border-white/[0.07] p-4 sm:p-5 min-h-[220px] flex-1 font-mono text-[14.5px] leading-7 whitespace-pre-wrap break-words text-zinc-100">
              {s.text ? (
                <>
                  {s.text}
                  {s.running && !s.settling ? <span className="tf-cursor" aria-hidden="true" /> : null}
                </>
              ) : (
                <span className="text-zinc-500">
                  {s.running
                    ? status === 'Generating'
                      ? 'Generating the first batch…'
                      : status + '…'
                    : isHosted
                      ? 'Select a verified testnet session on the left and click "Replay verified run live".'
                      : s.id
                        ? 'No output received.'
                        : 'Output will appear here as verified token batches arrive.'}
                </span>
              )}
            </div>

            {/* Telemetry Grid (preserves exact .tabular-nums indices for browser.mjs) */}
            <TelemetryGrid
              generated={s.generated}
              received={s.n}
              acknowledged={s.units}
              unacknowledged={s.unacknowledged}
              signed={s.signed}
              accepted={s.ack}
              unit={unit}
            />

            {/* Real-time Escrow Authorization Bar */}
            <EscrowMeter
              deposit={info?.deposit}
              budget={s.budget || budget}
              signed={s.signed}
              accepted={s.ack}
              unit={unit}
            />

            {/* Verified Settlement Receipt & Channel Link */}
            <ReceiptCard
              receipt={s.receipt}
              sessionId={s.id}
              status={status}
              unit={unit}
              channel={s.channel}
              channelUrl={s.channelUrl}
            />
          </article>
        </section>
      </main>
    </div>
  )
}
