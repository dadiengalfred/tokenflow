import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { DiamondMark } from '../components/DiamondMark'
import { PipelineRail } from '../components/PipelineRail'
import { EscrowMeter } from '../components/EscrowMeter'
import { TelemetryGrid } from '../components/TelemetryGrid'
import { ReceiptCard } from '../components/ReceiptCard'
import { ChannelLogCard, type ChannelLogEntry } from '../components/ChannelLogCard'
import { SessionSidebar, type HistoryItem } from '../components/SessionSidebar'
import recorded from '../lib/recorded-data.json'
import { stoppedReplay } from '../lib/replay'
import { cloudReply, type Usage } from '../lib/cloudChat'
import { reply as browserReply, type Turn } from '../lib/browserModel'
import {
  ensureTestnetWallet,
  openTestnetChannel,
  signBatchVoucher,
  closeTestnetChannel,
} from '../lib/liveChannel'

const ENCODER = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
const EXPLORER = 'https://stellar.expert/explorer/testnet/'
const CUSTOM_STORAGE = 'tokenflow.browserChats.v1'
const FOLLOWUP_STORAGE = 'tokenflow.proofFollowups.v1'

type RecordedRunKey = keyof typeof recorded.runs
type RecordedRun = (typeof recorded.runs)[RecordedRunKey]
const RECORDED_ORDER: RecordedRunKey[] = ['story', 'cut', 'watch']

type TurnReceipt = {
  payout: string
  refund: string
  fees: string
  tx: Array<{ id: string; ledger: number; url: string }>
}

type TurnSettlement = {
  id: string
  status: string
  budget: string
  generated: number
  received: number
  acknowledged: number
  unacknowledged: number
  signed: string
  accepted: string
  channel: string | null
  channelUrl: string | null
  receipt: TurnReceipt | null
  running?: boolean
  settling?: boolean
  cancel?: boolean
}

type HostedTurn = Turn & {
  modelLabel?: string
  budget?: string
  usage?: Usage
  settlement?: TurnSettlement
}

type CustomThread = {
  id: string
  turns: HostedTurn[]
  updated: number
  cloud?: boolean
  usage?: Usage
  budget?: string
}

type ProofFollowupMap = Record<
  string,
  { turns: HostedTurn[]; usage?: Usage; updated: number }
>

const STARTER_CARDS = [
  {
    key: 'story' as const,
    title: 'Lighthouse Story',
    desc: 'Stream poetry in verified batches and settle acknowledged tokens on Stellar Testnet.',
    prompt:
      'Write a lyrical poem in ten lines about a lighthouse that dreams of sailing past the moon.',
    meta: '0.050 XLM · 50/68 tok',
  },
  {
    key: 'cut' as const,
    title: 'Early Interruption',
    desc: 'Stop mid-stream and automatically refund the unused Soroban escrow balance.',
    prompt:
      'Explain in four crisp sentences how cumulative payment vouchers signed locally settle on Stellar Soroban.',
    meta: '0.025 XLM · 25/50 tok',
  },
  {
    key: 'watch' as const,
    title: 'Offline Watcher',
    desc: 'Verify voucher settlement before the deadline while the gateway is offline.',
    prompt:
      'Write three short haikus about deterministic software that stops safely during streaming.',
    meta: '0.075 XLM · 75/75 tok',
  },
] as const

function xlmFromStroops(stroops: string | number | bigint) {
  const v = BigInt(stroops)
  const whole = v / 10_000_000n
  const frac = String(v % 10_000_000n)
    .padStart(7, '0')
    .replace(/0{1,4}$/, '')
  return `${whole}.${frac}`
}

function xlmToStroops(xlm: string | null | undefined): bigint {
  if (!xlm) return 0n
  const clean = xlm.trim()
  if (!/^\d+(?:\.\d+)?$/.test(clean)) return 0n
  const [whole, frac = ''] = clean.split('.')
  return BigInt(whole) * 10_000_000n + BigInt((frac + '0000000').slice(0, 7))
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

const HOSTED_INFO = {
  network: 'Stellar Testnet',
  currency: 'test XLM',
  model: 'NVIDIA · nemotron-3-ultra-550b-a55b',
  ready: true,
  build: 'live-testnet',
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
    d.model ?? '',
    d.status ?? '',
    d.running ? '1' : '0',
    d.cancel ? '1' : '0',
    d.settling ? '1' : '0',
    d.generated ?? '',
    d.n ?? '',
    d.units ?? '',
    d.offer?.ticket ?? '',
    d.displayedAck ?? '',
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

type ProviderChoice = 'auto' | 'nvidia' | 'qwen'
type HostedModelChoice = 'cloud' | 'local'

type ModelOption = {
  id: 'nvidia' | 'qwen'
  label: string
  subtitle: string
  available: boolean
}

const DEFAULT_MODELS: ModelOption[] = [
  {
    id: 'nvidia',
    label: 'NVIDIA · nemotron-3-ultra-550b-a55b',
    subtitle: 'Primary · Cloud Ultra 550B',
    available: true,
  },
  {
    id: 'qwen',
    label: 'Qwen2.5-0.5B-Instruct-GGUF/Q4_K_M',
    subtitle: 'Fallback · Local CPU pinned GGUF',
    available: true,
  },
]

const HOSTED_MODELS: Array<{
  id: HostedModelChoice
  label: string
  shortLabel: string
  subtitle: string
}> = [
  {
    id: 'cloud',
    label: 'NVIDIA · nemotron-3-ultra-550b-a55b',
    shortLabel: 'Nemotron 3 Ultra · NVIDIA',
    subtitle: 'Primary · Live cloud streaming + Stellar Testnet',
  },
  {
    id: 'local',
    label: 'Qwen2.5-0.5B-Instruct (On device)',
    shortLabel: 'Qwen2.5 · On device',
    subtitle: 'Private · In-browser WebAssembly + Stellar Testnet',
  },
]

function isValidTurnArray(val: unknown): val is HostedTurn[] {
  return (
    Array.isArray(val) &&
    val.every(
      (m: any) =>
        m &&
        ['user', 'assistant'].includes(m.role) &&
        typeof m.content === 'string',
    )
  )
}

function latestSettledTurn(turns: HostedTurn[]): TurnSettlement | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].role === 'assistant' && turns[i].settlement) {
      return turns[i].settlement!
    }
  }
  return null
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
  const [selectedRunKey, setSelectedRunKey] = useState<RecordedRunKey>('story')
  const [selectedProvider, setSelectedProvider] = useState<ProviderChoice>('auto')
  const [modelMenuOpen, setModelMenuOpen] = useState(false)
  const modelMenuRef = useRef<HTMLDivElement>(null)
  const threadBottomRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Hosted continuous multi-turn + live Stellar Testnet Soroban channel state
  const [hostedModel, setHostedModel] = useState<HostedModelChoice>('cloud')
  const [activeCustomId, setActiveCustomId] = useState<string>('')
  const [customThreads, setCustomThreads] = useState<CustomThread[]>([])
  const [proofFollowups, setProofFollowups] = useState<ProofFollowupMap>({})
  const [pendingTurns, setPendingTurns] = useState<HostedTurn[] | null>(null)
  const [liveTurn, setLiveTurn] = useState<TurnSettlement | null>(null)
  const [inspectedTurnId, setInspectedTurnId] = useState<string | null>(null)
  const chatAbortRef = useRef<AbortController | null>(null)

  // Local mode refs & display-approval handshake
  const stopping = useRef('')
  const [seen, setSeen] = useState<{ id: string; ticket: string; units: number } | null>(null)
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

  // Load saved hosted custom chats & proof follow-up turns
  useEffect(() => {
    try {
      const savedCustom = JSON.parse(localStorage.getItem(CUSTOM_STORAGE) || '[]')
      if (
        Array.isArray(savedCustom) &&
        savedCustom.every(
          (t: any) =>
            typeof t?.id === 'string' &&
            isValidTurnArray(t.turns) &&
            t.turns.length > 0,
        )
      ) {
        setCustomThreads(savedCustom)
      }
    } catch {}
    try {
      const savedFollowups = JSON.parse(localStorage.getItem(FOLLOWUP_STORAGE) || '{}')
      if (savedFollowups && typeof savedFollowups === 'object') {
        const clean: ProofFollowupMap = {}
        for (const [k, v] of Object.entries(savedFollowups as Record<string, any>)) {
          if (v && isValidTurnArray(v.turns) && v.turns.length > 0) {
            clean[k] = {
              turns: v.turns,
              usage: v.usage,
              updated: typeof v.updated === 'number' ? v.updated : Date.now(),
            }
          }
        }
        setProofFollowups(clean)
      }
    } catch {}
    return () => {
      chatAbortRef.current?.abort()
    }
  }, [])

  const persistCustomThreads = useCallback((next: CustomThread[]) => {
    setCustomThreads(next)
    try {
      localStorage.setItem(CUSTOM_STORAGE, JSON.stringify(next))
    } catch {}
  }, [])

  const persistProofFollowups = useCallback((next: ProofFollowupMap) => {
    setProofFollowups(next)
    try {
      localStorage.setItem(FOLLOWUP_STORAGE, JSON.stringify(next))
    } catch {}
  }, [])

  // Detect local supervised API vs hosted Vercel workspace
  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        if (location.host !== '127.0.0.1:3064') throw new Error('Hosted')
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
      const initialKey: RecordedRunKey =
        qRun === 'cut' || qRun === 'watch' || qRun === 'story' ? qRun : 'story'
      setSelectedRunKey(initialKey)
      setActiveCustomId('')
      setInspectedTurnId(null)
      setSession(buildRecordedSession(recorded.runs[initialKey]))
      setPrompt('')
      setBudget('1.000')
    })()
    return () => {
      active = false
    }
  }, [router.query.run])

  // Local mode browser display-approval handshake
  const pending = s.offer
  const activeOffer =
    envMode === 'local' &&
    s.running &&
    !s.cancel &&
    !s.settling &&
    pending &&
    s.n === pending.units &&
    s.n > s.units &&
    !s.displayedAck
  const rendered = pending && seen?.ticket === pending.ticket && seen?.id === s.id
  const acknowledged = s.displayedAck ?? (rendered ? seen?.units : s.units)

  useEffect(() => {
    if (!activeOffer || rendered || stopping.current === s.id) return
    const timer = setInterval(() => {
      if (!document.hidden && stopping.current !== s.id)
        setSeen({ id: s.id, ticket: pending.ticket, units: pending.units })
    }, 450)
    return () => clearInterval(timer)
  }, [activeOffer, rendered, pending?.ticket, s.id])

  useEffect(() => {
    if (!activeOffer || !rendered || !seen) return
    let disposed = false
    let frame = 0
    let timer: ReturnType<typeof setTimeout>
    const send = async () => {
      if (disposed || stopping.current === seen.id) return
      if (!document.hidden) {
        try {
          const response = await fetch('/api/session', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-tokenflow': 'local' },
            body: JSON.stringify({
              action: 'ack',
              sessionId: seen.id,
              ticket: seen.ticket,
              units: seen.units,
            }),
            signal: AbortSignal.timeout(2500),
          })
          if (response.ok || response.status === 409) return
        } catch {}
      }
      if (!disposed) timer = setTimeout(send, 300)
    }
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(send)
    })
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [activeOffer, rendered, seen])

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
      opts?: {
        prompt?: string
        budget?: string
        sessionId?: string
        preferredProvider?: ProviderChoice
        delivery?: { ticket: string; units: number }
      },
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
                delivery: opts?.delivery,
                preferredProvider: opts?.preferredProvider,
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

  useEffect(() => {
    if (!modelMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModelMenuOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [modelMenuOpen])

  // Hosted interactive replay engine (plays back verified Stellar Testnet batches for Turn 1)
  const startHostedReplay = useCallback(
    (runKey: RecordedRunKey) => {
      if (chatAbortRef.current || liveTurn) return
      clearReplayTimers()
      replayCancelRef.current = false
      const run = recorded.runs[runKey]
      setSelectedRunKey(runKey)
      setActiveCustomId('')
      setInspectedTurnId(run.id)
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
        setSession(buildRecordedSession(run))
      })

      for (const step of steps) {
        replayTimers.current.push(setTimeout(step.fn, step.delay))
      }
    },
    [clearReplayTimers, liveTurn],
  )

  const stopHostedReplay = useCallback(() => {
    replayCancelRef.current = true
    clearReplayTimers()
    setSession(stoppedReplay)
  }, [clearReplayTimers])

  const isHosted = envMode === 'hosted'
  const chatBusy = Boolean(liveTurn)
  const activeCustomThread = useMemo(
    () => (activeCustomId ? customThreads.find((t) => t.id === activeCustomId) ?? null : null),
    [activeCustomId, customThreads],
  )
  const isProofView = isHosted && !activeCustomId && Boolean(s.id)
  const activeProofRun = isProofView
    ? RECORDED_ORDER.map((k) => recorded.runs[k]).find((r) => r.id === s.id) ??
      recorded.runs[selectedRunKey]
    : null
  const activeProofFollowups =
    isProofView && s.id ? proofFollowups[s.id]?.turns ?? [] : []

  // Scroll smoothly when follow-up or custom turns stream in
  useEffect(() => {
    if (!isHosted) return
    if (pendingTurns || activeCustomThread || activeProofFollowups.length > 0) {
      threadBottomRef.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [isHosted, pendingTurns, activeCustomThread?.turns.length, activeProofFollowups.length])

  // Real live Stellar Testnet Soroban channel per turn (ZERO mock data!)
  const sendHostedMessage = useCallback(async () => {
    if (chatAbortRef.current || s.running || liveTurn) return
    const request = prompt.trim()
    if (!request) return
    if (request.includes('<|')) {
      setError('Remove the reserved model delimiter <| from your message.')
      return
    }
    if (!/^(1(\.0{1,3})?|0\.\d{1,3})$/.test(budget) || Number(budget) <= 0) {
      setError('Set a valid spend cap between 0.001 and 1.000 test XLM.')
      return
    }

    const useCloud =
      activeCustomThread ? activeCustomThread.cloud !== false : hostedModel === 'cloud'
    const label = useCloud
      ? 'Nemotron 3 Ultra · NVIDIA'
      : 'Qwen2.5-0.5B · On device'

    const controller = new AbortController()
    chatAbortRef.current = controller
    const turnId = crypto.randomUUID()
    const isCustomTarget = !isProofView || !activeProofRun
    const customThreadId = isCustomTarget
      ? activeCustomThread?.id || crypto.randomUUID()
      : ''

    setPrompt('')
    setError('')
    setInspectedTurnId(turnId)

    const initialTurn: TurnSettlement = {
      id: turnId,
      status: 'Funding',
      budget,
      generated: 0,
      received: 0,
      acknowledged: 0,
      unacknowledged: 0,
      signed: '0.000',
      accepted: '0.000',
      channel: null,
      channelUrl: null,
      receipt: null,
      running: true,
      settling: false,
      cancel: false,
    }
    setLiveTurn(initialTurn)

    const priorTurns: HostedTurn[] = isCustomTarget
      ? activeCustomThread?.turns ?? []
      : proofFollowups[activeProofRun!.id]?.turns ?? []

    const nextTurns: HostedTurn[] = [
      ...priorTurns,
      { role: 'user', content: request, budget },
    ]
    const contextTurns: Turn[] = isCustomTarget
      ? nextTurns.map(({ role, content }) => ({ role, content }))
      : [
          { role: 'user', content: activeProofRun!.prompt },
          {
            role: 'assistant',
            content: activeProofRun!.batches.map((b) => b.text).join(''),
          },
          ...nextTurns.map(({ role, content }) => ({ role, content })),
        ]

    if (isCustomTarget) {
      setActiveCustomId(customThreadId)
    }

    let output = ''
    const buildSnapshot = (settlementSnap?: TurnSettlement): HostedTurn[] => [
      ...nextTurns,
      {
        role: 'assistant',
        content: output,
        modelLabel: label,
        settlement: settlementSnap,
      },
    ]
    setPendingTurns(buildSnapshot(initialTurn))

    let wallet: Awaited<ReturnType<typeof ensureTestnetWallet>> | null = null
    let opened: Awaited<ReturnType<typeof openTestnetChannel>> | null = null
    let generatedTokens = 0
    let receivedTokens = 0
    let queuedAckUnits = 0
    let ackUnits = 0
    let ackStroops = 0n
    let highestSig = ''
    let pieceCount = 0
    let ackChain: Promise<void> = Promise.resolve()

    const patchLive = (patch: Partial<TurnSettlement>) => {
      setLiveTurn((prev) => (prev ? { ...prev, ...patch } : prev))
    }

    const enqueueAck = (unitsToAck: number) => {
      if (!opened || unitsToAck <= 0 || controller.signal.aborted) return
      const ch = opened.channel
      const secret = opened.commitSecret
      const lim = opened.limit
      ackChain = ackChain.then(async () => {
        if (controller.signal.aborted) return
        const allowed = Math.min(unitsToAck, lim - ackUnits, 25)
        if (allowed <= 0) return
        patchLive({ status: 'Awaiting ACK' })
        try {
          const res = await signBatchVoucher({
            channel: ch,
            commitSecret: secret,
            previousStroops: String(ackStroops),
            units: allowed,
            limit: lim,
          })
          // If user clicked Stop while ACK was signing, do not advance commitment.
          if (controller.signal.aborted) return
          ackUnits += allowed
          ackStroops = BigInt(res.amount)
          highestSig = res.signature
          patchLive({
            status: 'Receiving',
            acknowledged: ackUnits,
            unacknowledged: Math.max(0, receivedTokens - ackUnits),
            signed: res.amountXlm,
            accepted: res.amountXlm,
          })
        } catch (err) {
          if (!controller.signal.aborted) throw err
        }
      })
    }

    try {
      // 1. Fund ephemeral Stellar Testnet accounts (reused across turns in this browser session)
      wallet = await ensureTestnetWallet(controller.signal)
      if (controller.signal.aborted) throw new Error('aborted')

      // 2. Open a fresh real Soroban one-way payment channel on Stellar Testnet
      patchLive({ status: 'Opening channel' })
      opened = await openTestnetChannel(wallet, budget, controller.signal)
      patchLive({
        status: 'Generating',
        channel: opened.channel,
        channelUrl: opened.channelUrl,
      })
      if (controller.signal.aborted) throw new Error('aborted')

      // 3. Stream real tokens in verified 6 -> 25 batches with real Ed25519 Soroban vouchers
      const onPiece = (piece: string) => {
        if (controller.signal.aborted) return
        output += piece
        pieceCount += 1
        setPendingTurns(buildSnapshot())
        if (!useCloud && opened) {
          receivedTokens = Math.min(opened.limit, pieceCount)
          generatedTokens = Math.max(generatedTokens, receivedTokens)
          patchLive({
            status: 'Receiving',
            generated: generatedTokens,
            received: receivedTokens,
            unacknowledged: Math.max(0, receivedTokens - ackUnits),
          })
          const threshold = queuedAckUnits === 0 ? 6 : 25
          while (
            !controller.signal.aborted &&
            receivedTokens - queuedAckUnits >= threshold &&
            queuedAckUnits < opened.limit
          ) {
            const batchSize = Math.min(threshold, opened.limit - queuedAckUnits)
            queuedAckUnits += batchSize
            enqueueAck(batchSize)
          }
        }
      }

      if (useCloud) {
        await cloudReply(
          contextTurns,
          controller.signal,
          onPiece,
          (u) => {
            if (controller.signal.aborted || !opened) return
            if (typeof u.received === 'number') {
              receivedTokens = Math.min(opened.limit, Math.max(receivedTokens, u.received))
            }
            if (typeof u.generated === 'number') {
              generatedTokens = Math.max(generatedTokens, u.generated)
            } else {
              generatedTokens = Math.max(generatedTokens, receivedTokens)
            }
            patchLive({
              status: 'Receiving',
              generated: generatedTokens,
              received: receivedTokens,
              unacknowledged: Math.max(0, receivedTokens - ackUnits),
            })
            const threshold = queuedAckUnits === 0 ? 6 : 25
            while (
              !controller.signal.aborted &&
              receivedTokens - queuedAckUnits >= threshold &&
              queuedAckUnits < opened.limit
            ) {
              const batchSize = Math.min(threshold, opened.limit - queuedAckUnits)
              queuedAckUnits += batchSize
              enqueueAck(batchSize)
            }
          },
          opened.limit,
        )
      } else {
        await browserReply(
          contextTurns,
          controller.signal,
          (st) => patchLive({ status: st === 'Thinking…' ? 'Generating' : 'Receiving' }),
          onPiece,
        )
      }

      // Final batch reconciliation on clean completion (never on Stop!)
      if (!controller.signal.aborted && opened) {
        const finalTotal = Math.min(
          opened.limit,
          Math.max(receivedTokens, generatedTokens, pieceCount),
        )
        receivedTokens = finalTotal
        generatedTokens = Math.max(generatedTokens, finalTotal)
        while (queuedAckUnits < finalTotal) {
          const step = Math.min(25, finalTotal - queuedAckUnits)
          queuedAckUnits += step
          enqueueAck(step)
        }
      }

      await ackChain
      if (!output && !controller.signal.aborted) throw new Error('empty')
    } catch (e) {
      if (!controller.signal.aborted) {
        const reason = e instanceof Error ? e.message : ''
        setError(
          reason === 'length'
            ? 'Message too long. Try a shorter prompt.'
            : reason === '429'
              ? 'NVIDIA rate limit reached. Try again in a moment.'
              : reason === '503'
                ? 'NVIDIA API key is not configured on this deployment. Switch to Qwen2.5 On device in the top menu.'
                : reason === 'empty'
                  ? 'Model returned no output. Please retry.'
                  : reason || 'Could not complete live Stellar Testnet channel turn.',
        )
      }
    }

    // Wait for any already-dispatched ACK promise before settling
    try {
      await ackChain
    } catch {}

    // 4. ALWAYS settle & refund the opened Soroban channel on Stellar Testnet (normal OR stopped!)
    let finalSettlement: TurnSettlement | undefined
    if (opened && wallet) {
      patchLive({
        status: 'Settling',
        settling: true,
        cancel: controller.signal.aborted,
        generated: Math.max(generatedTokens, receivedTokens),
        received: receivedTokens,
        acknowledged: ackUnits,
        unacknowledged: Math.max(0, receivedTokens - ackUnits),
        signed: xlmFromStroops(ackStroops),
        accepted: xlmFromStroops(ackStroops),
      })
      try {
        const closed = await closeTestnetChannel({
          channel: opened.channel,
          buyerSecret: wallet.buyerSecret,
          merchantSecret: wallet.merchantSecret,
          openTx: opened.openTx,
          amountStroops: String(ackStroops),
          signatureHex: highestSig,
        })
        finalSettlement = {
          id: turnId,
          status: 'Confirmed',
          budget,
          generated: Math.max(generatedTokens, receivedTokens),
          received: receivedTokens,
          acknowledged: ackUnits,
          unacknowledged: Math.max(0, receivedTokens - ackUnits),
          signed: closed.receipt.payout,
          accepted: closed.receipt.payout,
          channel: closed.channel,
          channelUrl: closed.channelUrl,
          receipt: closed.receipt,
          running: false,
          settling: false,
          cancel: controller.signal.aborted,
        }
      } catch (closeErr) {
        setError(
          closeErr instanceof Error
            ? `Channel ${opened.channel.slice(0, 8)}… settlement error: ${closeErr.message}`
            : 'Stellar Testnet settlement failed.',
        )
      }
    }

    if (output || finalSettlement) {
      const finalUsage: Usage = {
        generated: finalSettlement?.generated ?? Math.max(generatedTokens, receivedTokens),
        received: finalSettlement?.received ?? receivedTokens,
      }
      const completedTurns: HostedTurn[] = [
        ...nextTurns,
        {
          role: 'assistant',
          content: output || '(Stopped before first token — full 1.000 XLM refunded on-chain.)',
          modelLabel: label,
          usage: finalUsage,
          settlement: finalSettlement,
        },
      ]
      if (isCustomTarget) {
        const nextThread: CustomThread = {
          id: customThreadId,
          cloud: useCloud,
          usage: finalUsage,
          budget,
          turns: completedTurns,
          updated: Date.now(),
        }
        persistCustomThreads(
          [nextThread, ...customThreads.filter((t) => t.id !== customThreadId)].slice(0, 30),
        )
      } else if (activeProofRun) {
        persistProofFollowups({
          ...proofFollowups,
          [activeProofRun.id]: {
            turns: completedTurns,
            usage: finalUsage,
            updated: Date.now(),
          },
        })
      }
      if (finalSettlement) setInspectedTurnId(finalSettlement.id)
    } else {
      if (isCustomTarget && !activeCustomThread) setActiveCustomId('')
      setPrompt(request)
    }

    chatAbortRef.current = null
    setPendingTurns(null)
    setLiveTurn(null)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }, [
    s.running,
    liveTurn,
    prompt,
    budget,
    activeCustomThread,
    hostedModel,
    isProofView,
    activeProofRun,
    proofFollowups,
    customThreads,
    persistProofFollowups,
    persistCustomThreads,
  ])

  // Unified YOUR CHATS list: 3 verified Stellar Testnet proofs + any custom continuous chats (with accumulated totals!)
  const hostedHistory = useMemo<HistoryItem[]>(() => {
    const proofItems: HistoryItem[] = RECORDED_ORDER.map((k, idx) => {
      const run = recorded.runs[k]
      const extraTurns = proofFollowups[run.id]?.turns ?? []
      let paid = xlmToStroops(run.payout)
      let refund = xlmToStroops(run.refund)
      let units = run.acknowledged
      let generated = run.generated
      for (const t of extraTurns) {
        if (t.role === 'assistant' && t.settlement) {
          paid += xlmToStroops(t.settlement.receipt?.payout ?? t.settlement.accepted)
          if (t.settlement.receipt?.refund) refund += xlmToStroops(t.settlement.receipt.refund)
          units += t.settlement.acknowledged
          generated += t.settlement.generated
        }
      }
      const totalPayout = xlmFromStroops(paid)
      return {
        id: run.id,
        prompt: run.title,
        budget: '1.000',
        status: 'Confirmed',
        running: false,
        units,
        generated,
        ack: totalPayout,
        payout: totalPayout,
        refund: xlmFromStroops(refund),
        updated: Date.UTC(2026, 11, 30, 0, 50 - idx * 7),
        hasReceipt: true,
        turnCount: 2 + extraTurns.length,
      }
    })
    const customItems: HistoryItem[] = customThreads.map((t) => {
      let paid = 0n
      let refund = 0n
      let units = 0
      let generated = 0
      let anyReceipt = false
      let lastBudget = t.budget || '1.000'
      let lastStatus = 'Saved'
      for (const turn of t.turns) {
        if (turn.role === 'assistant' && turn.settlement) {
          paid += xlmToStroops(turn.settlement.receipt?.payout ?? turn.settlement.accepted)
          if (turn.settlement.receipt?.refund) {
            refund += xlmToStroops(turn.settlement.receipt.refund)
            anyReceipt = true
          }
          units += turn.settlement.acknowledged
          generated += turn.settlement.generated
          lastBudget = turn.settlement.budget || lastBudget
          lastStatus = turn.settlement.status || lastStatus
        }
      }
      const totalPayout = xlmFromStroops(paid)
      return {
        id: t.id,
        prompt: t.turns[0]?.content || 'Live chat',
        budget: lastBudget,
        status: lastStatus,
        running: false,
        units,
        generated: generated || (t.usage?.generated ?? 0),
        ack: totalPayout,
        payout: anyReceipt ? totalPayout : null,
        refund: anyReceipt ? xlmFromStroops(refund) : null,
        updated: t.updated,
        hasReceipt: anyReceipt,
        turnCount: t.turns.length,
      }
    })
    return [...proofItems, ...customItems]
  }, [proofFollowups, customThreads])

  // Full per-turn Soroban channel transaction log for the currently open chat thread
  const threadChannelLog = useMemo<ChannelLogEntry[]>(() => {
    if (!isHosted) return []
    const entries: ChannelLogEntry[] = []

    const pushSettlement = (
      turnNumber: number,
      promptText: string,
      st: TurnSettlement,
    ) => {
      const txs = st.receipt?.tx ?? []
      const lastTx = txs.length > 0 ? txs[txs.length - 1] : null
      entries.push({
        id: st.id,
        turnNumber,
        prompt: promptText,
        status: st.status,
        generated: st.generated,
        received: st.received,
        acknowledged: st.acknowledged,
        unacknowledged: st.unacknowledged,
        payout: st.receipt?.payout ?? st.accepted ?? '0.000',
        refund: st.receipt?.refund ?? null,
        fees: st.receipt?.fees ?? null,
        channel: st.channel,
        channelUrl: st.channelUrl,
        closeLedger: lastTx?.ledger ?? null,
        closeTxUrl: lastTx?.url ?? null,
        confirmed: Boolean(st.receipt),
      })
    }

    if (isProofView && s.id) {
      const txs = s.receipt?.tx ?? []
      const lastTx = txs.length > 0 ? txs[txs.length - 1] : null
      entries.push({
        id: s.id,
        turnNumber: 1,
        prompt: s.prompt || activeProofRun?.title || 'Verified proof',
        status: s.status || 'Confirmed',
        generated: s.generated ?? 0,
        received: s.n ?? 0,
        acknowledged: s.units ?? 0,
        unacknowledged: s.unacknowledged ?? 0,
        payout: s.receipt?.payout ?? s.ack ?? '0.000',
        refund: s.receipt?.refund ?? null,
        fees: s.receipt?.fees ?? null,
        channel: s.channel ?? null,
        channelUrl: s.channelUrl ?? null,
        closeLedger: lastTx?.ledger ?? null,
        closeTxUrl: lastTx?.url ?? null,
        confirmed: Boolean(s.receipt),
      })

      const turns = pendingTurns ?? activeProofFollowups
      for (let i = 0; i < turns.length; i++) {
        const turn = turns[i]
        if (turn.role !== 'assistant') continue
        const userPrompt = turns[i - 1]?.role === 'user' ? turns[i - 1].content : 'Follow-up'
        const isLive = Boolean(liveTurn && pendingTurns && i === turns.length - 1)
        const st = isLive ? liveTurn! : turn.settlement
        if (st) pushSettlement(Math.floor(i / 2) + 2, userPrompt, st)
      }
    } else if (activeCustomId) {
      const turns = pendingTurns ?? activeCustomThread?.turns ?? []
      for (let i = 0; i < turns.length; i++) {
        const turn = turns[i]
        if (turn.role !== 'assistant') continue
        const userPrompt = turns[i - 1]?.role === 'user' ? turns[i - 1].content : 'Chat turn'
        const isLive = Boolean(liveTurn && pendingTurns && i === turns.length - 1)
        const st = isLive ? liveTurn! : turn.settlement
        if (st) pushSettlement(Math.floor(i / 2) + 1, userPrompt, st)
      }
    }

    return entries
  }, [
    isHosted,
    isProofView,
    s,
    activeProofRun,
    pendingTurns,
    activeProofFollowups,
    liveTurn,
    activeCustomId,
    activeCustomThread,
  ])

  const replayStopped = isHosted && !s.running && s.status === 'Stopped'
  const locked = isHosted
    ? Boolean(s.running || chatBusy)
    : Boolean(s.running || (s.id && !s.receipt))
  const promptSize = ENCODER ? ENCODER.encode(prompt).length : prompt.length
  const maxBytes = isHosted ? 3000 : (info?.promptBytes ?? 512)
  const valid = isHosted
    ? Boolean(prompt.trim()) && promptSize <= maxBytes
    : Boolean(info?.ready) && Boolean(prompt.trim()) && promptSize <= maxBytes
  const unit = info?.currency || 'test XLM'

  // Determine which single turn's real Soroban channel is currently displayed in the right rail
  const activeHostedSettlement: TurnSettlement | null = useMemo(() => {
    if (!isHosted) return null
    if (liveTurn) return liveTurn
    if (s.running) {
      return {
        id: s.id,
        status: s.status,
        budget: s.budget || '1.000',
        generated: s.generated ?? 0,
        received: s.n ?? 0,
        acknowledged: s.units ?? 0,
        unacknowledged: s.unacknowledged ?? 0,
        signed: s.signed ?? '0.000',
        accepted: s.ack ?? '0.000',
        channel: s.channel ?? null,
        channelUrl: s.channelUrl ?? null,
        receipt: s.receipt ?? null,
        running: true,
        settling: Boolean(s.settling),
        cancel: Boolean(s.cancel),
      }
    }

    const threadTurns = activeCustomId
      ? activeCustomThread?.turns ?? []
      : activeProofFollowups

    if (inspectedTurnId) {
      if (isProofView && s.id === inspectedTurnId) {
        return {
          id: s.id,
          status: s.status || 'Confirmed',
          budget: s.budget || '1.000',
          generated: s.generated ?? 0,
          received: s.n ?? 0,
          acknowledged: s.units ?? 0,
          unacknowledged: s.unacknowledged ?? 0,
          signed: s.signed ?? '0.000',
          accepted: s.ack ?? '0.000',
          channel: s.channel ?? null,
          channelUrl: s.channelUrl ?? null,
          receipt: s.receipt ?? null,
        }
      }
      const found = threadTurns.find((t) => t.settlement?.id === inspectedTurnId)
      if (found?.settlement) return found.settlement
    }

    const latest = latestSettledTurn(threadTurns)
    if (latest) return latest

    if (isProofView && s.id) {
      return {
        id: s.id,
        status: s.status || 'Confirmed',
        budget: s.budget || '1.000',
        generated: s.generated ?? 0,
        received: s.n ?? 0,
        acknowledged: s.units ?? 0,
        unacknowledged: s.unacknowledged ?? 0,
        signed: s.signed ?? '0.000',
        accepted: s.ack ?? '0.000',
        channel: s.channel ?? null,
        channelUrl: s.channelUrl ?? null,
        receipt: s.receipt ?? null,
      }
    }

    return null
  }, [
    isHosted,
    liveTurn,
    s,
    activeCustomId,
    activeCustomThread,
    activeProofFollowups,
    inspectedTurnId,
    isProofView,
  ])

  const status = isHosted
    ? activeHostedSettlement?.status || 'Ready'
    : s.status || (envMode === 'detecting' ? 'Connecting' : 'Ready')

  const rightHasReceipt = isHosted
    ? Boolean(activeHostedSettlement?.receipt)
    : Boolean(s.receipt)
  const badgeTone = statusBadgeTone(status, rightHasReceipt)
  const history: HistoryItem[] = isHosted
    ? hostedHistory
    : Array.isArray(s.history)
      ? s.history
      : []

  const activeSidebarId = isHosted ? (activeCustomId || s.id) : s.id
  const customMessages: HostedTurn[] = activeCustomId
    ? (pendingTurns ?? activeCustomThread?.turns ?? [])
    : []
  const proofFollowupMessages: HostedTurn[] = isProofView
    ? (pendingTurns ?? activeProofFollowups)
    : []
  const hasConversation = isHosted
    ? Boolean(activeCustomId || s.id)
    : Boolean(s.id)

  const modelList: ModelOption[] =
    Array.isArray(info?.models) && info.models.length > 0
      ? info.models
      : DEFAULT_MODELS
  const selectedModelMeta =
    selectedProvider === 'auto'
      ? null
      : modelList.find((m) => m.id === selectedProvider) ?? null
  const activeHostedModelMeta =
    HOSTED_MODELS.find(
      (m) =>
        m.id ===
        (activeCustomThread ? (activeCustomThread.cloud === false ? 'local' : 'cloud') : hostedModel),
    ) ?? HOSTED_MODELS[0]

  const selectorLabel = isHosted
    ? activeHostedModelMeta.shortLabel
    : selectedProvider === 'auto'
      ? `Auto · ${info?.model || 'NVIDIA · nemotron-3-ultra-550b-a55b'}`
      : selectedModelMeta?.label || info?.model || 'NVIDIA · nemotron-3-ultra-550b-a55b'

  const modelDisplay = isHosted
    ? activeProofRun?.model || activeHostedModelMeta.shortLabel
    : s.model || selectedModelMeta?.label || info?.model || 'NVIDIA · nemotron-3-ultra-550b-a55b'

  const handleAction = () => {
    if (isHosted) {
      if (chatBusy) {
        if (!liveTurn?.settling) {
          chatAbortRef.current?.abort()
          setLiveTurn((prev) =>
            prev ? { ...prev, cancel: true, status: 'Settling' } : prev,
          )
        }
        return
      }
      if (s.running) {
        stopHostedReplay()
        return
      }
      void sendHostedMessage()
      return
    }
    const action = s.running ? 'stop' : locked ? 'resume' : 'start'
    if (action === 'stop') stopping.current = s.id
    callLocal(action, {
      prompt,
      budget,
      preferredProvider: selectedProvider,
      sessionId: s.id,
      delivery:
        action === 'stop' && rendered && seen
          ? { ticket: seen.ticket, units: seen.units }
          : undefined,
    })
  }

  const handleNewChat = useCallback(() => {
    if (isHosted) {
      if (chatAbortRef.current || liveTurn) return
      clearReplayTimers()
      replayCancelRef.current = true
      setActiveCustomId('')
      setInspectedTurnId(null)
      setSession({ status: 'Ready' })
      setPrompt('')
      setBudget('1.000')
      setError('')
      if (router.query.run) {
        void router.replace('/dashboard', undefined, { shallow: true })
      }
      requestAnimationFrame(() => textareaRef.current?.focus())
      return
    }
    callLocal('new')
  }, [isHosted, liveTurn, clearReplayTimers, callLocal, router])

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      if (isHosted) {
        if (chatAbortRef.current || liveTurn) return
        clearReplayTimers()
        replayCancelRef.current = true
        setError('')
        setInspectedTurnId(null)
        const matchKey = RECORDED_ORDER.find((k) => recorded.runs[k].id === sessionId)
        if (matchKey) {
          setSelectedRunKey(matchKey)
          setActiveCustomId('')
          setSession(buildRecordedSession(recorded.runs[matchKey]))
          setPrompt('')
          setBudget('1.000')
          return
        }
        const custom = customThreads.find((t) => t.id === sessionId)
        if (custom) {
          setActiveCustomId(custom.id)
          setSession({ status: 'Ready' })
          setPrompt('')
          setBudget(custom.budget || '1.000')
        }
        return
      }
      callLocal('select', { sessionId })
    },
    [isHosted, liveTurn, clearReplayTimers, customThreads, callLocal],
  )

  const handleStarterCard = (card: (typeof STARTER_CARDS)[number]) => {
    if (locked || busy) return
    setPrompt(card.prompt)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  const actionDisabled = isHosted
    ? chatBusy
      ? Boolean(liveTurn?.settling || liveTurn?.cancel)
      : !s.running && !valid
    : busy ||
      !s.status ||
      (!locked && !valid) ||
      Boolean(s.running && (s.cancel || s.settling))

  const actionLabel = isHosted
    ? chatBusy
      ? liveTurn?.settling
        ? 'Settling…'
        : liveTurn?.cancel
          ? 'Stopping…'
          : 'Cancel & settle'
      : s.running
        ? 'Stop'
        : 'Send'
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

  // Right-rail metrics: 100% aligned to the single active/selected Soroban channel!
  const rightGenerated = isHosted
    ? (activeHostedSettlement?.generated ?? null)
    : s.generated
  const rightReceived = isHosted
    ? (activeHostedSettlement?.received ?? null)
    : s.n
  const rightAcknowledged = isHosted
    ? (activeHostedSettlement?.acknowledged ?? null)
    : acknowledged
  const rightUnacknowledged = isHosted
    ? (activeHostedSettlement?.unacknowledged ?? null)
    : envMode === 'local' && acknowledged != null
      ? s.n - acknowledged
      : s.unacknowledged
  const rightSigned = isHosted
    ? (activeHostedSettlement?.signed ?? null)
    : s.signed
  const rightAccepted = isHosted
    ? (activeHostedSettlement?.accepted ?? null)
    : s.ack
  const rightBudget = isHosted
    ? (activeHostedSettlement?.budget || budget)
    : (s.budget || budget)
  const rightReceipt = isHosted
    ? (activeHostedSettlement?.receipt ?? null)
    : s.receipt
  const rightChannel = isHosted
    ? (activeHostedSettlement?.channel ?? null)
    : s.channel
  const rightChannelUrl = isHosted
    ? (activeHostedSettlement?.channelUrl ?? null)
    : s.channelUrl
  const rightSessionId = isHosted
    ? activeHostedSettlement?.id
    : s.id

  const composerBox = (
    <div className="tf-composer p-3.5 sm:p-4 w-full">
      <div className="flex items-start gap-2.5">
        <span className="mt-1 text-zinc-400 text-xs select-none" aria-hidden="true">
          ✦
        </span>
        <textarea
          ref={textareaRef}
          className="w-full bg-transparent text-[14px] leading-6 text-white placeholder:text-zinc-500 focus:outline-none resize-none min-h-[48px] max-h-[150px]"
          rows={2}
          disabled={locked || busy}
          maxLength={maxBytes}
          value={prompt}
          placeholder={
            isHosted
              ? isProofView
                ? `Continue this chat (opens a fresh Stellar Testnet Soroban channel)…`
                : `Ask ${activeHostedModelMeta.shortLabel} anything (billed on Stellar Testnet in 6→25 token batches)…`
              : 'Ask me anything… (billed in verified batches of up to 25 tokens)'
          }
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (isHosted) {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                !actionDisabled
              ) {
                e.preventDefault()
                handleAction()
              }
            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !actionDisabled) {
              e.preventDefault()
              handleAction()
            }
          }}
        />
      </div>

      {/* Bottom Controls inside Composer — ALWAYS shows Cap + Batches! */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-2 border-t border-white/[0.06]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Spend cap pill (sole <input> on page for browser.mjs compatibility) */}
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.1] text-xs text-zinc-300">
            <span className="text-zinc-500">Cap</span>
            <input
              className="w-[50px] bg-transparent text-white font-mono text-xs tf-num focus:outline-none text-right"
              inputMode="decimal"
              disabled={locked || busy}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              aria-label="Spend cap in test XLM"
            />
            <span className="font-mono text-[11px] text-zinc-400">XLM</span>
          </label>

          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] text-[11px] font-mono text-zinc-400 whitespace-nowrap">
            {info ? `Batches ${info.firstBatch}→${info.maxBatch}` : 'Batches 6→25'}
          </span>

          <span
            className={
              'text-[11px] font-mono tf-num whitespace-nowrap ' +
              (promptSize > maxBytes ? 'text-red-400' : 'text-zinc-500')
            }
          >
            {promptSize}/{maxBytes} B
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isHosted && isProofView ? (
            <span
              role="button"
              tabIndex={locked ? -1 : 0}
              aria-disabled={locked}
              onClick={() => {
                if (!locked) startHostedReplay(selectedRunKey)
              }}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !locked) {
                  e.preventDefault()
                  startHostedReplay(selectedRunKey)
                }
              }}
              className={
                'tf-send-btn stop select-none ' +
                (locked ? 'opacity-40 pointer-events-none' : '')
              }
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M2.75 8a5.25 5.25 0 1 0 1.4-3.57M2.75 2.75v2.75H5.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Replay</span>
            </span>
          ) : null}

          {/* Sole <button> on page for browser.mjs compatibility */}
          <button
            type="button"
            className={`tf-send-btn${s.running || chatBusy ? ' stop' : ''}`}
            disabled={actionDisabled}
            onClick={handleAction}
          >
            <span>{actionLabel}</span>
            {s.running || chatBusy ? (
              <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <rect x="2" y="2" width="8" height="8" rx="1.5" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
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
    </div>
  )

  return (
    <div className="tf-shell min-h-[100dvh] lg:h-[100dvh] flex flex-col lg:flex-row lg:overflow-hidden">
      {/* LEFT PANE: Unified Navigation, Verified Proofs + Live Chat History, and Escrow Card */}
      <SessionSidebar
        history={history}
        activeId={activeSidebarId}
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

      {/* CENTER PANE: Unified Monochrome Continuous Chat Workspace */}
      <div className="flex-1 min-w-0 p-2 sm:p-2.5 lg:h-full flex">
        <div className="tf-canvas rounded-[20px] w-full flex flex-col min-h-[600px] lg:min-h-0 lg:h-full overflow-hidden">
          {/* Canvas Top Bar */}
          <header className="flex items-center justify-between gap-3 px-4 sm:px-5 h-13 py-2.5 border-b border-white/[0.06] flex-none relative z-20">
            <div className="flex items-center gap-2 min-w-0">
              {/* Interactive Model Switcher Pill */}
              <div ref={modelMenuRef} className="relative min-w-0">
                <div
                  role="button"
                  tabIndex={locked ? -1 : 0}
                  aria-haspopup="listbox"
                  aria-expanded={modelMenuOpen}
                  title={selectorLabel}
                  onClick={() => {
                    if (!locked && !activeCustomThread) setModelMenuOpen((v) => !v)
                  }}
                  onKeyDown={(e) => {
                    if (
                      (e.key === 'Enter' || e.key === ' ') &&
                      !locked &&
                      !activeCustomThread
                    ) {
                      e.preventDefault()
                      setModelMenuOpen((v) => !v)
                    }
                  }}
                  className={
                    'inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] border border-white/[0.11] text-xs text-zinc-200 min-w-0 max-w-[240px] sm:max-w-[320px] select-none transition-colors ' +
                    (!locked && !activeCustomThread
                      ? 'hover:bg-white/[0.1] hover:border-white/[0.22] cursor-pointer'
                      : 'opacity-90')
                  }
                >
                  <span
                    className={
                      'w-1.5 h-1.5 rounded-full flex-none ' +
                      (info?.ready ? 'bg-emerald-400' : 'bg-amber-400')
                    }
                  />
                  <span className="truncate font-mono text-[11px]">{selectorLabel}</span>
                  {!activeCustomThread ? (
                    <svg
                      width="11"
                      height="11"
                      viewBox="0 0 12 12"
                      fill="none"
                      className={
                        'flex-none text-zinc-400 transition-transform ' +
                        (modelMenuOpen ? 'rotate-180' : '')
                      }
                      aria-hidden="true"
                    >
                      <path
                        d="M3 4.5L6 7.5L9 4.5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : null}
                </div>

                {modelMenuOpen ? (
                  <div
                    role="listbox"
                    aria-label="Select inference model"
                    className="absolute left-0 mt-2 w-[310px] rounded-2xl bg-[#0c0e13] border border-white/[0.14] shadow-[0_24px_60px_rgba(0,0,0,0.85)] p-1.5 z-40"
                  >
                    <div className="px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500">
                      {isHosted ? 'Live Metered Model' : 'Inference Model'}
                    </div>

                    {isHosted ? (
                      HOSTED_MODELS.map((m) => {
                        const active = hostedModel === m.id
                        return (
                          <div
                            key={m.id}
                            role="option"
                            aria-selected={active}
                            onClick={() => {
                              setHostedModel(m.id)
                              setModelMenuOpen(false)
                            }}
                            className={
                              'px-2.5 py-2 rounded-xl cursor-pointer transition-colors flex items-start justify-between gap-2 ' +
                              (active
                                ? 'bg-white/[0.1] text-white'
                                : 'text-zinc-300 hover:bg-white/[0.05]')
                            }
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium flex items-center gap-1.5 min-w-0">
                                <span className="w-1.5 h-1.5 rounded-full flex-none bg-emerald-400" />
                                <span className="truncate font-mono text-[11.5px]">
                                  {m.shortLabel}
                                </span>
                              </div>
                              <div className="text-[10.5px] text-zinc-500 mt-0.5 pl-3 truncate">
                                {m.subtitle}
                              </div>
                            </div>
                            {active ? (
                              <span className="text-xs text-white font-mono flex-none">✓</span>
                            ) : null}
                          </div>
                        )
                      })
                    ) : (
                      <>
                        <div
                          role="option"
                          aria-selected={selectedProvider === 'auto'}
                          onClick={() => {
                            setSelectedProvider('auto')
                            setModelMenuOpen(false)
                          }}
                          className={
                            'px-2.5 py-2 rounded-xl cursor-pointer transition-colors flex items-start justify-between gap-2 ' +
                            (selectedProvider === 'auto'
                              ? 'bg-white/[0.1] text-white'
                              : 'text-zinc-300 hover:bg-white/[0.05]')
                          }
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                              <span>Auto (Recommended)</span>
                            </div>
                            <div className="text-[11px] font-mono text-zinc-500 mt-0.5 truncate">
                              NVIDIA → Qwen2.5
                            </div>
                          </div>
                          {selectedProvider === 'auto' ? (
                            <span className="text-xs text-white font-mono">✓</span>
                          ) : null}
                        </div>

                        <div className="my-1 border-t border-white/[0.06]" />

                        {modelList.map((m) => {
                          const active = selectedProvider === m.id
                          return (
                            <div
                              key={m.id}
                              role="option"
                              aria-selected={active}
                              aria-disabled={!m.available}
                              onClick={() => {
                                if (!m.available) return
                                setSelectedProvider(m.id)
                                setModelMenuOpen(false)
                              }}
                              className={
                                'px-2.5 py-2 rounded-xl transition-colors flex items-start justify-between gap-2 ' +
                                (!m.available
                                  ? 'opacity-45 cursor-not-allowed text-zinc-500'
                                  : active
                                    ? 'bg-white/[0.1] text-white cursor-pointer'
                                    : 'text-zinc-300 hover:bg-white/[0.05] cursor-pointer')
                              }
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-medium flex items-center gap-1.5 min-w-0">
                                  <span
                                    className={
                                      'w-1.5 h-1.5 rounded-full flex-none ' +
                                      (m.available ? 'bg-emerald-400' : 'bg-zinc-600')
                                    }
                                  />
                                  <span className="truncate font-mono text-[11.5px]">
                                    {m.label}
                                  </span>
                                </div>
                                <div className="text-[10.5px] text-zinc-500 mt-0.5 pl-3 truncate">
                                  {m.available ? m.subtitle : 'Unavailable'}
                                </div>
                              </div>
                              {active ? (
                                <span className="text-xs text-white font-mono flex-none">✓</span>
                              ) : null}
                            </div>
                          )
                        })}
                      </>
                    )}
                  </div>
                ) : null}
              </div>

              <span role="status" className={`badge ${badgeTone}`}>
                {status}
              </span>
            </div>

            <div className="flex items-center gap-3.5 text-[12.5px] flex-none">
              <span className="hidden sm:inline-block font-medium text-white border-b border-white pb-0.5">
                Dashboard
              </span>
              <Link
                href="/"
                className="text-zinc-400 hover:text-white transition-colors"
              >
                Overview
              </Link>
              <Link
                href="/#verify"
                className="hidden sm:inline-block text-zinc-400 hover:text-white transition-colors"
              >
                Verify
              </Link>
              {isHosted && activeCustomThread && !locked ? (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (confirm('Delete this conversation from this browser?')) {
                      persistCustomThreads(
                        customThreads.filter((t) => t.id !== activeCustomThread.id),
                      )
                      handleNewChat()
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      if (confirm('Delete this conversation from this browser?')) {
                        persistCustomThreads(
                          customThreads.filter((t) => t.id !== activeCustomThread.id),
                        )
                        handleNewChat()
                      }
                    }
                  }}
                  className="chip whitespace-nowrap cursor-pointer"
                >
                  Delete chat
                </span>
              ) : null}
            </div>
          </header>

          {/* Hosted Mode Context Strip */}
          {isHosted ? (
            <div className="px-4 sm:px-5 py-2 bg-white/[0.03] border-b border-white/[0.07] flex items-center justify-between gap-3 text-[11px] text-zinc-400 flex-none">
              <span className="truncate">
                <strong className="font-mono uppercase tracking-wider text-zinc-200 mr-2">
                  Live Stellar Testnet Channels
                </strong>
                Every turn opens &amp; settles a real Soroban channel with ephemeral Friendbot keys. Click any turn badge to inspect its receipt.
              </span>
            </div>
          ) : null}

          {/* Center Main Content: Welcome State OR Continuous Multi-Turn Chat Thread */}
          {!hasConversation ? (
            <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-8 flex flex-col items-center justify-center">
              <div className="w-full max-w-[680px] flex flex-col items-center">
                <div className="tf-emblem-hero w-15 h-15 sm:w-16 sm:h-16 rounded-2xl grid place-items-center text-white mb-5">
                  <DiamondMark className="w-8 h-8" />
                </div>

                <div className="font-mono text-[10.5px] uppercase tracking-[0.22em] text-zinc-400 mb-2">
                  STELLAR SOROBAN CHANNEL
                </div>
                <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.035em] text-white text-center mb-6">
                  Pay for the output you accept
                </h1>

                {composerBox}

                {error ? (
                  <p
                    role="alert"
                    className="w-full mt-3 px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300"
                  >
                    {error}
                  </p>
                ) : null}

                {/* 3 Monochrome Starter Cards */}
                <div className="grid sm:grid-cols-3 gap-3 w-full mt-5">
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
                      className="tf-starter-card p-3.5 cursor-pointer flex flex-col justify-between min-h-[120px] select-none"
                    >
                      <div className="flex items-center justify-between mb-2.5">
                        <span className="w-7 h-7 rounded-lg bg-white/[0.06] border border-white/[0.1] grid place-items-center text-zinc-200 text-[11px] font-mono">
                          0{i + 1}
                        </span>
                        <span className="text-zinc-500 text-xs">↗</span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold text-white truncate mb-1">
                          {card.title}
                        </div>
                        <p className="text-[11.5px] text-zinc-400 leading-relaxed line-clamp-2">
                          {card.desc}
                        </p>
                        <div className="mt-2 font-mono text-[10px] text-zinc-300 tf-num truncate">
                          {card.meta}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col">
              {/* Continuous Chat Thread */}
              <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
                <div className="w-full space-y-6">
                  {/* Turn 1 (Recorded Stellar Testnet proof OR Local supervised session) */}
                  {!activeCustomId && s.id ? (
                    <>
                      <div className="flex justify-end">
                        <div className="max-w-[78%] rounded-2xl rounded-tr-sm px-4 py-3 bg-white/[0.09] border border-white/[0.14] text-[14.5px] text-white leading-relaxed shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                          <div className="flex items-center justify-between gap-4 mb-1 font-mono text-[10px] text-zinc-400">
                            <span className="truncate">YOU · RUN {s.id.slice(0, 8)}</span>
                            <span className="whitespace-nowrap">
                              CAP {s.budget} {unit}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap break-words">{s.prompt}</p>
                        </div>
                      </div>

                      <div className="w-full">
                        <div className="flex items-center justify-between gap-3 mb-2.5 flex-wrap">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-6 h-6 rounded-lg bg-white/[0.08] border border-white/[0.15] grid place-items-center text-white flex-none">
                              <DiamondMark className="w-3.5 h-3.5" />
                            </span>
                            <span
                              title={modelDisplay}
                              className="font-mono text-xs text-zinc-400 truncate"
                            >
                              {modelDisplay}
                            </span>
                            {isHosted && s.receipt ? (
                              <span
                                role="button"
                                tabIndex={0}
                                onClick={() => setInspectedTurnId(s.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    setInspectedTurnId(s.id)
                                  }
                                }}
                                className={
                                  'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-mono text-[10.5px] cursor-pointer transition-colors ' +
                                  (activeHostedSettlement?.id === s.id
                                    ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                                    : 'bg-white/[0.04] border border-white/[0.1] text-zinc-400 hover:text-white')
                                }
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                {s.receipt.payout} XLM · {s.units}/{s.generated} tok
                              </span>
                            ) : null}
                            {s.running ? (
                              <span className="font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                                · {isHosted ? 'replaying stream…' : status + '…'}
                              </span>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-2 flex-none">
                            {isHosted && proofFollowupMessages.length > 0 && !locked ? (
                              <span
                                role="button"
                                tabIndex={0}
                                className="chip whitespace-nowrap cursor-pointer"
                                onClick={() => {
                                  const next = { ...proofFollowups }
                                  delete next[s.id]
                                  persistProofFollowups(next)
                                  setInspectedTurnId(s.id)
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    const next = { ...proofFollowups }
                                    delete next[s.id]
                                    persistProofFollowups(next)
                                    setInspectedTurnId(s.id)
                                  }
                                }}
                              >
                                Clear follow-ups
                              </span>
                            ) : null}

                            {!locked && (s.receipt || replayStopped) ? (
                              <span
                                role="button"
                                tabIndex={busy ? -1 : 0}
                                className="chip whitespace-nowrap cursor-pointer"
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
                        </div>

                        <div className="w-full pl-0 sm:pl-8 text-[15px] leading-[1.8] whitespace-pre-wrap break-words text-zinc-100">
                          {s.text ? (
                            <>
                              {s.text}
                              {s.running && !s.settling ? (
                                <span className="tf-cursor" aria-hidden="true" />
                              ) : null}
                            </>
                          ) : (
                            <span className="text-zinc-500 font-mono text-sm">
                              {s.running
                                ? status === 'Generating'
                                  ? 'Generating the first batch…'
                                  : status + '…'
                                : 'No output received.'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Continuous Follow-Up Turns — each with its own real Soroban Testnet channel! */}
                      {proofFollowupMessages.map((m, idx) => {
                        const isLatestPending =
                          chatBusy && idx === proofFollowupMessages.length - 1
                        const turnMeta = isLatestPending ? liveTurn : m.settlement
                        return m.role === 'user' ? (
                          <div key={`pf-${idx}`} className="flex justify-end">
                            <div className="max-w-[78%] rounded-2xl rounded-tr-sm px-4 py-3 bg-white/[0.09] border border-white/[0.14] text-[14.5px] text-white leading-relaxed shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                              <div className="flex items-center justify-between gap-4 mb-1 font-mono text-[10px] text-zinc-400">
                                <span>
                                  YOU · TURN {Math.floor(idx / 2) + 2}
                                </span>
                                {m.budget ? (
                                  <span className="whitespace-nowrap">
                                    CAP {m.budget} {unit}
                                  </span>
                                ) : null}
                              </div>
                              <p className="whitespace-pre-wrap break-words">{m.content}</p>
                            </div>
                          </div>
                        ) : (
                          <div key={`pf-${idx}`} className="w-full">
                            <div className="flex items-center gap-2 mb-2.5 flex-wrap">
                              <span className="w-6 h-6 rounded-lg bg-white/[0.08] border border-white/[0.15] grid place-items-center text-white flex-none">
                                <DiamondMark className="w-3.5 h-3.5" />
                              </span>
                              <span className="font-mono text-xs text-zinc-400 truncate">
                                {m.modelLabel || activeHostedModelMeta.shortLabel}
                              </span>
                              {turnMeta ? (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => setInspectedTurnId(turnMeta.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault()
                                      setInspectedTurnId(turnMeta.id)
                                    }
                                  }}
                                  className={
                                    'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-mono text-[10.5px] cursor-pointer transition-colors ' +
                                    (activeHostedSettlement?.id === turnMeta.id
                                      ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                                      : 'bg-white/[0.04] border border-white/[0.1] text-zinc-400 hover:text-white')
                                  }
                                >
                                  <span
                                    className={
                                      'w-1.5 h-1.5 rounded-full ' +
                                      (turnMeta.receipt
                                        ? 'bg-emerald-400'
                                        : 'bg-white animate-pulse')
                                    }
                                  />
                                  {turnMeta.receipt
                                    ? `${turnMeta.receipt.payout} XLM · ${turnMeta.acknowledged}/${turnMeta.generated} tok`
                                    : turnMeta.status}
                                </span>
                              ) : null}
                            </div>
                            <div className="w-full pl-0 sm:pl-8 text-[15px] leading-[1.8] whitespace-pre-wrap break-words text-zinc-100">
                              {m.content ? (
                                <>
                                  {m.content}
                                  {isLatestPending && !liveTurn?.settling ? (
                                    <span className="tf-cursor" aria-hidden="true" />
                                  ) : null}
                                </>
                              ) : (
                                <span className="text-zinc-500 font-mono text-sm">
                                  {liveTurn?.status === 'Funding'
                                    ? 'Funding ephemeral Testnet channel account…'
                                    : liveTurn?.status === 'Opening channel'
                                      ? 'Opening Soroban payment channel on Stellar Testnet…'
                                      : liveTurn?.status
                                        ? `${liveTurn.status}…`
                                        : ''}
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </>
                  ) : null}

                  {/* Custom Continuous Chat Thread (started via + New Chat) */}
                  {activeCustomId
                    ? customMessages.map((m, idx) => {
                        const isLatestPending =
                          chatBusy && idx === customMessages.length - 1
                        const turnMeta = isLatestPending ? liveTurn : m.settlement
                        return m.role === 'user' ? (
                          <div key={`cm-${idx}`} className="flex justify-end">
                            <div className="max-w-[78%] rounded-2xl rounded-tr-sm px-4 py-3 bg-white/[0.09] border border-white/[0.14] text-[14.5px] text-white leading-relaxed shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                              <div className="flex items-center justify-between gap-4 mb-1 font-mono text-[10px] text-zinc-400">
                                <span>YOU · TURN {Math.floor(idx / 2) + 1}</span>
                                <span className="whitespace-nowrap">
                                  CAP {m.budget || budget} {unit}
                                </span>
                              </div>
                              <p className="whitespace-pre-wrap break-words">{m.content}</p>
                            </div>
                          </div>
                        ) : (
                          <div key={`cm-${idx}`} className="w-full">
                            <div className="flex items-center gap-2 mb-2.5 flex-wrap">
                              <span className="w-6 h-6 rounded-lg bg-white/[0.08] border border-white/[0.15] grid place-items-center text-white flex-none">
                                <DiamondMark className="w-3.5 h-3.5" />
                              </span>
                              <span className="font-mono text-xs text-zinc-400 truncate">
                                {m.modelLabel || activeHostedModelMeta.shortLabel}
                              </span>
                              {turnMeta ? (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => setInspectedTurnId(turnMeta.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault()
                                      setInspectedTurnId(turnMeta.id)
                                    }
                                  }}
                                  className={
                                    'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-mono text-[10.5px] cursor-pointer transition-colors ' +
                                    (activeHostedSettlement?.id === turnMeta.id
                                      ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                                      : 'bg-white/[0.04] border border-white/[0.1] text-zinc-400 hover:text-white')
                                  }
                                >
                                  <span
                                    className={
                                      'w-1.5 h-1.5 rounded-full ' +
                                      (turnMeta.receipt
                                        ? 'bg-emerald-400'
                                        : 'bg-white animate-pulse')
                                    }
                                  />
                                  {turnMeta.receipt
                                    ? `${turnMeta.receipt.payout} XLM · ${turnMeta.acknowledged}/${turnMeta.generated} tok`
                                    : turnMeta.status}
                                </span>
                              ) : null}
                            </div>
                            <div className="w-full pl-0 sm:pl-8 text-[15px] leading-[1.8] whitespace-pre-wrap break-words text-zinc-100">
                              {m.content ? (
                                <>
                                  {m.content}
                                  {isLatestPending && !liveTurn?.settling ? (
                                    <span className="tf-cursor" aria-hidden="true" />
                                  ) : null}
                                </>
                              ) : (
                                <span className="text-zinc-500 font-mono text-sm">
                                  {liveTurn?.status === 'Funding'
                                    ? 'Funding ephemeral Testnet channel account…'
                                    : liveTurn?.status === 'Opening channel'
                                      ? 'Opening Soroban payment channel on Stellar Testnet…'
                                      : liveTurn?.status
                                        ? `${liveTurn.status}…`
                                        : ''}
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })
                    : null}

                  <div ref={threadBottomRef} />
                </div>
              </div>

              {/* Pinned Full-Width Bottom Composer Bar */}
              <div className="flex-none px-5 sm:px-8 pb-4 pt-2 border-t border-white/[0.06] bg-[#0a0b0f]/92 backdrop-blur-md">
                <div className="w-full">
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

      {/* RIGHT PANE: Live Token Generation, Settlement Statement & Channel Inspector */}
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
            {info?.network || 'Testnet'}
          </span>
        </div>

        <div className="space-y-4 flex-1">
          {/* 1. Pipeline Stepper */}
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.15em] text-zinc-500 mb-2">
              Channel State
            </div>
            <PipelineRail
              status={status}
              running={Boolean(s.running || chatBusy)}
              hasReceipt={rightHasReceipt}
            />
          </div>

          {/* 2. Live 6-Cell Token & Payment Telemetry — 100% aligned to active Soroban channel */}
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.15em] text-zinc-500 mb-2">
              Token Accounting
            </div>
            <TelemetryGrid
              generated={rightGenerated}
              received={rightReceived}
              acknowledged={rightAcknowledged}
              unacknowledged={rightUnacknowledged}
              signed={rightSigned}
              accepted={rightAccepted}
              unit={unit}
            />
          </div>

          {/* 3. Escrow Utilization Bar */}
          <EscrowMeter
            deposit={info?.deposit}
            budget={rightBudget}
            signed={rightSigned || '0.000'}
            accepted={rightAccepted || '0.000'}
            unit={unit}
          />

          {/* 4. Verified Settlement Receipt & Soroban Channel */}
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.15em] text-zinc-500 mb-2">
              Verification &amp; Channel
            </div>
            <ReceiptCard
              receipt={rightReceipt}
              replayStopped={replayStopped}
              sessionId={rightSessionId}
              status={status}
              unit={unit}
              channel={rightChannel}
              channelUrl={rightChannelUrl}
            />
          </div>

          {/* 5. Accumulated Thread Totals & Per-Turn Transaction Log */}
          {isHosted && threadChannelLog.length > 0 ? (
            <ChannelLogCard
              entries={threadChannelLog}
              activeId={activeHostedSettlement?.id}
              unit={unit}
              onSelect={setInspectedTurnId}
            />
          ) : null}
        </div>
      </aside>
    </div>
  )
}
