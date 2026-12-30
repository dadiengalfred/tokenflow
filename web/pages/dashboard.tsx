import { useState, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { PipelineRail } from '../components/PipelineRail'
import { EscrowMeter } from '../components/EscrowMeter'
import { TelemetryGrid } from '../components/TelemetryGrid'
import { ReceiptCard } from '../components/ReceiptCard'
import { SessionSidebar, type HistoryItem } from '../components/SessionSidebar'
import recorded from '../lib/recorded-data.json'

const ENCODER = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
const EXPLORER = 'https://stellar.expert/explorer/testnet/'

type RecordedRun = (typeof recorded.runs)[keyof typeof recorded.runs]
const RECORDED_ORDER: Array<keyof typeof recorded.runs> = ['story', 'cut', 'watch']

const STARTER_CARDS = [
  {
    key: 'story' as const,
    title: 'Lighthouse Story',
    desc: 'Stream Qwen2.5 poetry and settle 50 acknowledged tokens on interruption.',
    prompt:
      'Write a lyrical ten-line poem about a lighthouse that dreams of sailing past the moon.',
    meta: '0.050 XLM · 50/68 tok',
  },
  {
    key: 'cut' as const,
    title: 'Early Interruption',
    desc: 'Cancel after the first batch ACK and automatically refund 0.975 XLM.',
    prompt:
      'Explain in four crisp sentences how cumulative off-chain payment vouchers settle on Stellar Soroban.',
    meta: '0.025 XLM · 25/50 tok',
  },
  {
    key: 'watch' as const,
    title: 'Offline Watcher',
    desc: 'Verify deadline-protected voucher settlement while the gateway is offline.',
    prompt:
      'Write three short haikus about deterministic software that stops safely mid-stream.',
    meta: '0.075 XLM · 75/75 tok',
  },
] as const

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
      const qRun = typeof router.query.run === 'string' ? router.query.run : ''
      if (qRun === 'story' || qRun === 'cut' || qRun === 'watch') {
        setSelectedRunKey(qRun)
        const initial = buildRecordedSession(recorded.runs[qRun])
        setSession({ ...initial, history: HOSTED_HISTORY })
        setPrompt(initial.prompt)
        setBudget('1.000')
      } else {
        setSession({ status: 'Ready', history: HOSTED_HISTORY })
        setPrompt('')
        setBudget('1.000')
      }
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
      setPrompt('')
      setBudget(s.budget ?? defaultDepositRef.current)
      initialized.current = true
    } else {
      setPrompt('')
      setBudget(defaultDepositRef.current)
    }
  }, [envMode, s.id, s.budget])

  useEffect(() => () => clearReplayTimers(), [clearReplayTimers])

  // Hosted interactive replay engine (plays back real verified testnet batches)
  const startHostedReplay = useCallback(
    (runKey: keyof typeof recorded.runs) => {
      clearReplayTimers()
      replayCancelRef.current = false
      const run = recorded.runs[runKey]
      setSelectedRunKey(runKey)
      setPrompt('')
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

      push(420, () =>
        setSession((prev: any) => ({
          ...prev,
          status: 'Opening channel',
          channel: run.channel,
          channelUrl: EXPLORER + 'contract/' + run.channel,
        })),
      )

      push(420, () =>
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

        push(240, () =>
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
          push(42, () =>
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
          push(200, () =>
            setSession((prev: any) =>
              replayCancelRef.current ? prev : { ...prev, status: 'Awaiting ACK' },
            ),
          )
          push(240, () =>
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
          push(260, () =>
            setSession((prev: any) =>
              replayCancelRef.current
                ? prev
                : { ...prev, status: 'Stopped', cancel: true },
            ),
          )
        }
      }

      push(420, () =>
        setSession((prev: any) =>
          replayCancelRef.current
            ? prev
            : { ...prev, status: 'Settling', settling: true },
        ),
      )

      push(600, () => {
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

  const hasConversation = Boolean(s.id)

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
      setPrompt('')
      setBudget('1.000')
      return
    }
    callLocal('new')
  }, [isHosted, clearReplayTimers, callLocal])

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
        setPrompt('')
        setBudget('1.000')
        return
      }
      callLocal('select', { sessionId })
    },
    [isHosted, clearReplayTimers, callLocal],
  )

  const handleStarterCard = (card: (typeof STARTER_CARDS)[number]) => {
    if (locked || busy) return
    if (isHosted) {
      startHostedReplay(card.key)
    } else {
      setPrompt(card.prompt)
    }
  }

  const actionDisabled = isHosted
    ? false
    : busy ||
      !s.status ||
      (!locked && !valid) ||
      Boolean(s.running && (s.cancel || s.settling))

  const actionLabel = isHosted
    ? s.running
      ? 'Stop'
      : 'Replay'
    : busy
      ? 'Checking…'
      : s.running
        ? s.settling
          ? 'Settling…'
          : s.cancel
            ? 'Stopping…'
            : 'Cancel & settle'
        : locked
          ? 'Reconcile'
          : 'Fund & send'

  const composerBox = (
    <div className="tf-composer p-3.5 sm:p-4 w-full">
      <div className="flex items-start gap-2.5">
        <span className="mt-1 text-emerald-400 text-sm select-none" aria-hidden="true">
          ✦
        </span>
        <textarea
          className="w-full bg-transparent text-[14.5px] leading-6 text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none min-h-[54px] max-h-[160px]"
          rows={2}
          disabled={locked || busy}
          maxLength={info?.promptBytes}
          value={prompt}
          placeholder={
            isHosted
              ? 'Select a verified testnet session below or click Replay to stream real on-chain proofs…'
              : 'Ask me anything… (billed in verified batches of up to 25 tokens)'
          }
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !actionDisabled) {
              e.preventDefault()
              handleAction()
            }
          }}
        />
      </div>

      {/* Bottom Controls inside Composer */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 mt-2 border-t border-white/[0.06]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Spend cap pill (sole <input> on page for browser.mjs compatibility) */}
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.1] text-xs text-zinc-300">
            <span className="text-zinc-400">Cap</span>
            <input
              className="w-[54px] bg-transparent text-zinc-100 font-mono text-xs tf-num focus:outline-none text-right"
              inputMode="decimal"
              disabled={locked || busy || isHosted}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              aria-label="Spend cap in test XLM"
            />
            <span className="font-mono text-[11px] text-zinc-400">XLM</span>
          </label>

          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] text-[11.5px] font-mono text-zinc-400">
            {info ? `Batches ${info.firstBatch}→${info.maxBatch} tok` : 'Batch ACK'}
          </span>

          {!isHosted ? (
            <span
              className={
                'text-[11px] font-mono tf-num ' +
                (promptSize > maxBytes ? 'text-red-400' : 'text-zinc-500')
              }
            >
              {promptSize}/{maxBytes} B
            </span>
          ) : null}
        </div>

        {/* Sole <button> on page for browser.mjs compatibility */}
        <button
          type="button"
          className={`tf-send-btn${s.running ? ' stop' : ''}`}
          disabled={actionDisabled}
          onClick={handleAction}
        >
          <span>{actionLabel}</span>
          {s.running ? (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <rect x="2" y="2" width="8" height="8" rx="1.5" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M14 2L7.2 8.8M14 2l-4.2 12-2.6-5.2L2 6.2 14 2z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </button>
      </div>
    </div>
  )

  return (
    <div className="tf-shell min-h-[100dvh] lg:h-[100dvh] flex flex-col lg:flex-row lg:overflow-hidden">
      {/* Left Sidebar (Syntrix-style) */}
      <SessionSidebar
        history={history}
        activeId={s.id}
        locked={locked}
        busy={busy}
        isHosted={isHosted}
        modelReady={info?.ready}
        modelBuild={info?.build}
        deposit={info?.deposit}
        price={info?.price}
        unit={unit}
        onNew={handleNewChat}
        onSelect={handleSelectSession}
      />

      {/* Right Main Atmospheric Canvas */}
      <div className="flex-1 min-w-0 p-2 sm:p-3 lg:h-full flex">
        <div className="tf-canvas rounded-[22px] w-full flex flex-col min-h-[calc(100dvh-16px)] lg:min-h-0 lg:h-full overflow-hidden">
          {/* Canvas Top Bar */}
          <header className="flex items-center justify-between gap-3 px-5 sm:px-6 h-14 border-b border-white/[0.06] flex-none">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] border border-white/[0.1] text-xs font-medium text-zinc-200 truncate">
                <span
                  className={
                    'w-1.5 h-1.5 rounded-full flex-none ' +
                    (info?.ready ? 'bg-emerald-400' : 'bg-amber-400')
                  }
                />
                <span className="truncate font-mono text-[11.5px]">
                  {isHosted ? recorded.runs[selectedRunKey].model : info?.model || 'Qwen2.5-0.5B'}
                </span>
              </span>
              <span role="status" className={`badge ${badgeTone}`}>
                {status}
              </span>
            </div>

            <div className="flex items-center gap-4 text-[13px]">
              <span className="hidden sm:inline-block font-medium text-white border-b border-emerald-400 pb-0.5">
                Dashboard
              </span>
              <Link
                href="/"
                className="text-zinc-400 hover:text-zinc-100 transition-colors"
              >
                Overview
              </Link>
              <Link
                href="/#verify"
                className="hidden sm:inline-block text-zinc-400 hover:text-zinc-100 transition-colors"
              >
                Verify
              </Link>
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 font-mono text-[10.5px] uppercase tracking-wider text-emerald-300">
                {info?.network || 'Stellar Testnet'}
              </span>
            </div>
          </header>

          {/* Hosted Mode Transparency Strip */}
          {isHosted ? (
            <div className="px-5 sm:px-6 py-2 bg-emerald-500/[0.07] border-b border-emerald-500/20 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-zinc-300 flex-none">
              <span>
                <strong className="font-mono uppercase tracking-wider text-emerald-300 mr-2">
                  Hosted Replay Mode
                </strong>
                Replaying real verified Stellar Testnet proofs — zero fake hashes. Run locally on{' '}
                <code className="font-mono text-emerald-300">127.0.0.1:3064</code> for live custom
                prompts.
              </span>
              <Link href="/#verify" className="font-mono text-emerald-400 hover:text-emerald-300">
                Local setup →
              </Link>
            </div>
          ) : null}

          {/* Main Content Area */}
          {!hasConversation ? (
            /* STATE A: Serene Centered Welcome Canvas (matches reference screenshot!) */
            <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-8 flex flex-col items-center justify-center">
              <div className="w-full max-w-[780px] flex flex-col items-center">
                {/* Luminous Orb */}
                <div className="tf-orb w-16 h-16 mb-5" aria-hidden="true" />

                <div className="font-mono text-[11.5px] uppercase tracking-[0.22em] text-zinc-400 mb-2">
                  {isHosted ? 'VERIFIED TESTNET REPLAY' : 'STELLAR SOROBAN CHANNEL'}
                </div>
                <h1 className="text-2xl sm:text-[34px] font-medium tracking-[-0.03em] text-zinc-100 text-center mb-7">
                  Pay for the output you accept
                </h1>

                {/* Centered Elevated Chat Composer */}
                {composerBox}

                {error ? (
                  <p
                    role="alert"
                    className="w-full mt-3 px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300"
                  >
                    {error}
                  </p>
                ) : null}

                {/* 3 Quick-Start Feature Cards (matches Image / Video / Dev Assistant row!) */}
                <div className="grid sm:grid-cols-3 gap-3.5 w-full mt-5">
                  {STARTER_CARDS.map((card, i) => (
                    <div
                      key={card.key}
                      role="button"
                      tabIndex={locked || busy ? -1 : 0}
                      onClick={() => handleStarterCard(card)}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && !locked && !busy) {
                          e.preventDefault()
                          handleStarterCard(card)
                        }
                      }}
                      className="tf-starter-card p-4 cursor-pointer flex flex-col justify-between min-h-[128px] select-none"
                    >
                      <div className="flex items-center justify-between mb-3">
                        <span className="w-8 h-8 rounded-lg bg-white/[0.06] border border-white/[0.08] grid place-items-center text-emerald-300 text-xs font-mono">
                          0{i + 1}
                        </span>
                        <span className="text-zinc-500 text-sm">↗</span>
                      </div>
                      <div>
                        <div className="text-[14px] font-semibold text-zinc-100 mb-1">
                          {card.title}
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">{card.desc}</p>
                        <div className="mt-2 font-mono text-[10.5px] text-emerald-400/90 tf-num">
                          {card.meta}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* STATE B: Active / Historical Chat Conversation & Settlement Console */
            <div className="flex-1 min-h-0 flex flex-col">
              {/* Scrollable Conversation Thread */}
              <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
                <div className="max-w-[820px] mx-auto space-y-5">
                  {/* Live Settlement Pipeline */}
                  <PipelineRail
                    status={status}
                    running={Boolean(s.running)}
                    hasReceipt={Boolean(s.receipt)}
                  />

                  {/* User Prompt Message Bubble */}
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-3 bg-white/[0.08] border border-white/[0.12] text-sm text-zinc-100 leading-relaxed">
                      <div className="flex items-center justify-between gap-4 mb-1 font-mono text-[10.5px] text-zinc-400">
                        <span>PROMPT · RUN {s.id.slice(0, 8)}</span>
                        <span>CAP {s.budget} {unit}</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{s.prompt}</p>
                    </div>
                  </div>

                  {/* Assistant Metered Response Card */}
                  <div className="flex items-start gap-3">
                    <div className="tf-orb w-8 h-8 flex-none mt-0.5" aria-hidden="true" />
                    <div className="flex-1 min-w-0 rounded-2xl rounded-tl-sm bg-[#0b0e14]/90 border border-white/[0.09] p-4 sm:p-5">
                      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                        <span className="font-mono text-xs text-zinc-300 font-medium">
                          TokenFlow · {isHosted ? recorded.runs[selectedRunKey].model : info?.model}
                        </span>
                        {s.running ? (
                          <span className="font-mono text-[11px] text-emerald-400">
                            {isHosted ? 'replaying verified stream' : 'streaming metered batches'}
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
                            + New chat
                          </span>
                        ) : null}
                      </div>

                      {/* Stream Output Text */}
                      <div className="rounded-xl bg-[#07090d] border border-white/[0.06] p-4 min-h-[120px] font-mono text-[14px] leading-7 whitespace-pre-wrap break-words text-zinc-100 mb-4">
                        {s.text ? (
                          <>
                            {s.text}
                            {s.running && !s.settling ? (
                              <span className="tf-cursor" aria-hidden="true" />
                            ) : null}
                          </>
                        ) : (
                          <span className="text-zinc-500">
                            {s.running
                              ? status === 'Generating'
                                ? 'Generating the first batch…'
                                : status + '…'
                              : 'No output received.'}
                          </span>
                        )}
                      </div>

                      {/* 6-Cell Telemetry Grid */}
                      <TelemetryGrid
                        generated={s.generated}
                        received={s.n}
                        acknowledged={s.units}
                        unacknowledged={s.unacknowledged}
                        signed={s.signed}
                        accepted={s.ack}
                        unit={unit}
                      />

                      {/* Real-time Escrow Authorization Meter */}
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
                    </div>
                  </div>
                </div>
              </div>

              {/* Pinned Bottom Composer Bar */}
              <div className="flex-none px-5 sm:px-8 pb-4 pt-2 border-t border-white/[0.06] bg-[#0e1218]/90 backdrop-blur-md">
                <div className="max-w-[820px] mx-auto">
                  {error ? (
                    <p
                      role="alert"
                      className="mb-2.5 px-3.5 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300"
                    >
                      {error}
                    </p>
                  ) : null}
                  {composerBox}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
