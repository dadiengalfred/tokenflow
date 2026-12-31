import { memo } from 'react'
import Link from 'next/link'
import { DiamondMark } from './DiamondMark'

export type HistoryItem = {
  id: string
  prompt: string
  budget: string
  status: string
  running: boolean
  units: number
  generated: number
  ack: string
  payout: string | null
  refund: string | null
  updated: number
  turnCount?: number
  hasReceipt: boolean
}

type Props = {
  history: HistoryItem[]
  activeId?: string
  locked: boolean
  busy: boolean
  browserChat?: boolean
  isHosted: boolean
  modelReady?: boolean
  modelBuild?: string
  deposit?: string
  price?: string
  unit?: string
  onNew: () => void
  onSelect: (id: string) => void
}

function dotTone(item: HistoryItem) {
  if (item.running) return 'bg-white animate-pulse'
  if (item.hasReceipt) return 'bg-emerald-400'
  return 'bg-amber-400'
}

export const SessionSidebar = memo(function SessionSidebar({
  history,
  activeId,
  locked,
  busy,
  browserChat,
  isHosted,
  modelReady,
  modelBuild,
  deposit,
  price,
  unit,
  onNew,
  onSelect,
}: Props) {
  const canSwitch = !locked && !busy

  return (
    <aside
      className="tf-sidebar w-full lg:w-[248px] flex-none flex flex-col px-3.5 py-4 lg:h-full"
      aria-label="Workspace navigation and chat history"
    >
      {/* Brand Row — exact match to Landing Page */}
      <div className="flex items-center justify-between px-1 mb-4">
        <Link href="/" className="flex items-center gap-2.5 group min-w-0">
          <span className="w-7 h-7 rounded-lg bg-white/[0.08] border border-white/[0.15] grid place-items-center text-white flex-none">
            <DiamondMark className="w-4 h-4" />
          </span>
          <span className="text-[14.5px] font-semibold tracking-tight text-white truncate">
            TokenFlow
          </span>
        </Link>
        <Link
          href="/#verify"
          title="Offline verification"
          className="w-7 h-7 rounded-lg grid place-items-center text-zinc-400 hover:text-white hover:bg-white/[0.07] transition-colors flex-none"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="4.75" stroke="currentColor" strokeWidth="1.4" />
            <path d="M10.75 10.75L14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </Link>
      </div>

      {/* Prominent New Chat Pill */}
      <div
        role="button"
        tabIndex={canSwitch ? 0 : -1}
        aria-disabled={!canSwitch}
        onClick={() => {
          if (canSwitch) onNew()
        }}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && canSwitch) {
            e.preventDefault()
            onNew()
          }
        }}
        className={
          'flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-[13px] font-medium transition-all select-none mb-5 ' +
          (canSwitch
            ? 'bg-gradient-to-b from-white/[0.09] to-white/[0.04] border-white/[0.14] text-white hover:border-white/30 hover:from-white/[0.13] hover:to-white/[0.06] cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
            : 'bg-white/[0.03] border-white/[0.06] text-zinc-500 opacity-60 cursor-not-allowed')
        }
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="text-zinc-200" aria-hidden="true">
          <path
            d="M8 3.25v9.5M3.25 8h9.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
        <span>New Chat</span>
      </div>

      {/* Protocol Navigation */}
      <div className="mb-5">
        <div className="px-2 mb-2 text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500">
          Protocol
        </div>
        <nav className="space-y-0.5 text-[13px]" aria-label="Protocol sections">
          <Link
            href="/"
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="2.2" stroke="currentColor" strokeWidth="1.3" />
              <path d="M5 6h6M5 9.25h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
            <span className="truncate">Overview &amp; Problem</span>
          </Link>
          <Link
            href="/#how"
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3 4.5h10M3 8h7M3 11.5h5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              <circle cx="12" cy="11" r="2" stroke="currentColor" strokeWidth="1.3" />
            </svg>
            <span className="truncate">How it Works</span>
          </Link>
          <Link
            href="/#ack"
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M6.5 9.5l3-3M5 11a2.5 2.5 0 010-3.5l1.5-1.5a2.5 2.5 0 013.5 0M11 5a2.5 2.5 0 010 3.5L9.5 10a2.5 2.5 0 01-3.5 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
            <span className="truncate">ACK Ledger</span>
          </Link>
          <Link
            href="/#watch"
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.3" />
              <path d="M8 5v3l2 1.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
            <span className="truncate">Offline Watcher</span>
          </Link>
        </nav>
      </div>

      {/* Your Chats / Session History */}
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="px-2 mb-2 flex items-center justify-between">
          <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500">
            Your Chats
          </span>
          <span className="text-[10.5px] font-mono text-zinc-600 tf-num">
            {history.length}
          </span>
        </div>

        <div className="space-y-0.5 overflow-y-auto pr-0.5 max-h-[180px] lg:max-h-none flex-1">
          {history.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-zinc-500 leading-relaxed">
              {browserChat ? 'Your saved conversations will appear here.' : 'No sessions yet. Start a chat to open a metered channel.'}
            </p>
          ) : (
            history.map((item) => {
              const isActive = item.id === activeId
              return (
                <div
                  key={item.id}
                  title={item.prompt || item.id}
                  role="button"
                  tabIndex={canSwitch && !isActive ? 0 : -1}
                  aria-current={isActive ? 'true' : undefined}
                  aria-disabled={!canSwitch && !isActive}
                  onClick={() => {
                    if (canSwitch && !isActive) onSelect(item.id)
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && canSwitch && !isActive) {
                      e.preventDefault()
                      onSelect(item.id)
                    }
                  }}
                  className={
                    'px-2.5 py-2 rounded-lg transition-colors select-none ' +
                    (isActive
                      ? 'bg-white/[0.09] text-white border border-white/[0.1]'
                      : canSwitch
                        ? 'text-zinc-400 hover:text-white hover:bg-white/[0.045] cursor-pointer border border-transparent'
                        : 'text-zinc-500 opacity-55 cursor-not-allowed border border-transparent')
                  }
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full flex-none ${dotTone(item)}`} />
                    <span className="text-[12.5px] truncate flex-1">
                      {item.prompt || `Run ${item.id.slice(0, 8)}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pl-3.5 mt-0.5 font-mono text-[10.5px] text-zinc-500 tf-num">
                    {item.hasReceipt ? (
                      <>
                        <span className="text-zinc-300">
                          {item.payout ?? item.ack} XLM
                        </span>
                        <span>
                          {item.turnCount && item.turnCount > 2
                            ? `${item.units}/${item.generated} tok · +${item.turnCount - 2}`
                            : `${item.units}/${item.generated} tok`}
                        </span>
                      </>
                    ) : typeof item.turnCount === 'number' ? (
                      <>
                        <span className="text-zinc-400">Live chat</span>
                        <span>{item.turnCount} msgs</span>
                      </>
                    ) : (
                      <>
                        <span className={item.hasReceipt ? 'text-zinc-300' : ''}>
                          {item.payout ?? item.ack} XLM
                        </span>
                        <span>
                          {item.units}/{item.generated} tok
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Bottom Monochrome Escrow Card */}
      <div className="tf-pro-card p-3.5 mt-4">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="w-7 h-7 rounded-lg bg-white/[0.08] border border-white/[0.14] grid place-items-center text-white flex-none">
            <DiamondMark className="w-4 h-4" />
          </span>
          <span
            role="status"
            title={browserChat ? 'Recorded proofs' : isHosted ? 'Verified Replay' : modelBuild || 'Model offline'}
            className={
              'inline-flex items-center gap-1.5 font-mono text-[10.5px] min-w-0 ' +
              (modelReady ? 'text-emerald-400' : 'text-amber-400')
            }
          >
            <span
              className={
                'w-1.5 h-1.5 rounded-full flex-none ' +
                (modelReady ? 'bg-emerald-400' : 'bg-amber-400')
              }
            />
            <span className="truncate">
              {browserChat ? 'Recorded proofs' : isHosted
                ? 'Verified Replay'
                : modelReady
                  ? 'Online · ' + (modelBuild || 'local')
                  : 'Model offline'}
            </span>
          </span>
        </div>

        <div className="text-[13px] font-semibold text-white leading-snug">
          Soroban Channel Escrow
        </div>
        <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
          {browserChat ? 'Stellar testnet examples. Live chat does not sign or spend XLM.' : isHosted
            ? 'Real verified Stellar Testnet proofs. Run locally for live signing.'
            : 'Batch ACKs verified before signing. Fees settle separately.'}
        </p>

        <div className="flex items-baseline gap-1.5 mt-2.5 mb-3 tf-num">
          <span className="text-lg font-semibold text-white">{deposit || '1.000'}</span>
          <span className="text-[11px] font-mono text-zinc-400 truncate">
            {unit || 'test XLM'} · {price || '0.001'}/tok
          </span>
        </div>

        <Link
          href="/#verify"
          className="block w-full text-center py-2 px-3 rounded-full bg-white text-[#050608] hover:bg-zinc-200 text-xs font-semibold transition-colors"
        >
          Verify Proofs Offline
        </Link>
      </div>
    </aside>
  )
})
