import { useState, useEffect, useRef, useCallback } from 'react'
import { PipelineRail } from '../components/PipelineRail'
import { EscrowMeter } from '../components/EscrowMeter'
import { TelemetryGrid } from '../components/TelemetryGrid'
import { ReceiptCard } from '../components/ReceiptCard'
import { SessionSidebar, type HistoryItem } from '../components/SessionSidebar'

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

export default function Home() {
  const [s, setSession] = useState<any>({})
  const [info, setInfo] = useState<any>(undefined)
  const [error, setError] = useState('')
  const [prompt, setPrompt] = useState('')
  const [budget, setBudget] = useState('')
  const [busy, setBusy] = useState(false)

  const posting = useRef(false)
  const sequence = useRef(0)
  const initialized = useRef(false)
  const lastHydratedId = useRef<string | undefined>(undefined)
  const lastSig = useRef('')
  const runningRef = useRef(false)
  const defaultDepositRef = useRef('1.000')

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
      if (!initialized.current) {
        initialized.current = true
        setBudget((old) => old || data.deposit)
      }
    } catch {
      setInfo(null)
    }
  }, [])

  const call = useCallback(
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
    let done = false
    let timer: ReturnType<typeof setTimeout>

    const schedule = () => {
      if (done) return
      const delay = document.hidden ? 4000 : runningRef.current ? 200 : 1200
      timer = setTimeout(poll, delay)
    }

    const poll = async () => {
      if (!document.hidden || runningRef.current) {
        await call()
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
    fetchInfo()
    const infoInterval = setInterval(fetchInfo, 10000)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      done = true
      clearTimeout(timer)
      clearInterval(infoInterval)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [call, fetchInfo])

  // Sync prompt & budget only when switching between sessions or clearing to a new chat
  useEffect(() => {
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
  }, [s.id, s.prompt, s.budget])

  const locked = Boolean(s.running || (s.id && !s.receipt))
  const promptSize = ENCODER ? ENCODER.encode(prompt).length : prompt.length
  const maxBytes = info?.promptBytes ?? 512
  const valid =
    Boolean(info?.ready) && Boolean(prompt.trim()) && promptSize <= maxBytes
  const unit = info?.currency
  const status = s.status || 'Connecting'
  const badgeTone = statusBadgeTone(status, Boolean(s.receipt))
  const history: HistoryItem[] = Array.isArray(s.history) ? s.history : []

  const handleAction = () => {
    const action = s.running ? 'stop' : locked ? 'resume' : 'start'
    call(action, { prompt, budget })
  }

  const handleNewChat = useCallback(() => {
    call('new')
  }, [call])

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      call('select', { sessionId })
    },
    [call],
  )

  return (
    <div className="min-h-[100dvh] flex flex-col">
      {/* Topbar */}
      <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#08090a]/85 backdrop-blur-md">
        <div className="max-w-[1360px] mx-auto px-5 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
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
            <span className="hidden sm:inline text-zinc-600 font-mono text-xs">/</span>
            <span className="hidden sm:inline text-xs font-mono text-zinc-400 truncate">
              Supervised Local Session
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <a
              href="https://dadiengalfred.github.io/tokenflow/"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 bg-white/[0.04] border border-white/[0.09] hover:bg-white/[0.08] hover:text-zinc-100 transition-colors"
            >
              Recorded Replay ↗
            </a>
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
        <section className="grid xl:grid-cols-[252px_350px_minmax(0,1fr)] lg:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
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
                Session setup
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
                  Local model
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
                  {info?.ready
                    ? 'Online · ' + info.build
                    : info === undefined
                      ? 'Connecting…'
                      : 'Model unavailable'}
                </small>
              </div>
              <div className="text-sm font-mono font-medium text-zinc-100 break-words">
                {info?.model || '—'}
              </div>
            </div>

            <fieldset disabled={locked || busy} className="space-y-4">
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

              {/* Accessible non-button preset chips (preserves single <button> contract) */}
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
                busy ||
                !s.status ||
                (!locked && !valid) ||
                Boolean(s.running && (s.cancel || s.settling))
              }
              onClick={handleAction}
            >
              {busy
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
                    live stream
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
                    + Start new chat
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
