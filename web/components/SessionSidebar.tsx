import { memo } from 'react'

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
  hasReceipt: boolean
}

type Props = {
  history: HistoryItem[]
  activeId?: string
  locked: boolean
  busy: boolean
  onNew: () => void
  onSelect: (id: string) => void
}

function shortTime(ts: number) {
  if (!ts) return ''
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

function dotTone(item: HistoryItem) {
  if (item.running) return 'bg-emerald-400 animate-pulse'
  if (item.hasReceipt) return 'bg-emerald-400'
  return 'bg-amber-400'
}

export const SessionSidebar = memo(function SessionSidebar({
  history,
  activeId,
  locked,
  busy,
  onNew,
  onSelect,
}: Props) {
  const canSwitch = !locked && !busy

  return (
    <aside className="tf-panel p-4 flex flex-col min-w-0" aria-label="Chat sessions">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-200 font-semibold">
            Sessions
          </h2>
          <span className="font-mono text-[11px] text-zinc-500 tf-num">
            {history.length}
          </span>
        </div>
        <span
          role="button"
          tabIndex={canSwitch ? 0 : -1}
          aria-disabled={!canSwitch}
          className={
            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors select-none ' +
            (canSwitch
              ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 cursor-pointer'
              : 'bg-white/[0.04] border border-white/[0.06] text-zinc-500 cursor-not-allowed opacity-60')
          }
          onClick={() => {
            if (canSwitch) onNew()
          }}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && canSwitch) {
              e.preventDefault()
              onNew()
            }
          }}
        >
          <span className="text-sm leading-none">+</span>
          New chat
        </span>
      </div>

      {locked ? (
        <p className="text-[11px] text-zinc-500 mt-3 leading-relaxed">
          Finish or reconcile the active run before switching sessions.
        </p>
      ) : null}

      <div className="mt-3 space-y-1.5 max-h-[260px] xl:max-h-[580px] overflow-y-auto pr-0.5">
        {!activeId ? (
          <div className="px-3 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              New draft session
            </div>
            <p className="text-[11px] text-zinc-400 mt-1">
              Ready for a fresh prompt &amp; channel
            </p>
          </div>
        ) : null}

        {history.length === 0 ? (
          <div className="px-3 py-5 text-center rounded-xl bg-[#0a0c0f] border border-white/[0.06]">
            <p className="text-xs text-zinc-500 leading-relaxed">
              Completed runs will appear here with their verified settlement receipts.
            </p>
          </div>
        ) : (
          history.map((item) => {
            const isActive = item.id === activeId
            return (
              <div
                key={item.id}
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
                  'group px-3 py-2.5 rounded-xl border transition-colors select-none ' +
                  (isActive
                    ? 'bg-white/[0.06] border-emerald-500/35'
                    : canSwitch
                      ? 'bg-[#0a0c0f] border-white/[0.06] hover:border-white/[0.16] hover:bg-[#12151a] cursor-pointer'
                      : 'bg-[#0a0c0f] border-white/[0.05] opacity-60 cursor-not-allowed')
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full flex-none ${dotTone(item)}`} />
                    <span className="text-xs font-medium text-zinc-100 truncate">
                      {item.prompt || `Run ${item.id.slice(0, 8)}`}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-zinc-500 flex-none tf-num">
                    {shortTime(item.updated)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1.5 font-mono text-[11px] tf-num">
                  <span className={item.hasReceipt ? 'text-emerald-400' : 'text-zinc-400'}>
                    {item.payout ?? item.ack} XLM
                  </span>
                  <span className="text-zinc-500">
                    {item.units}/{item.generated} tok
                  </span>
                </div>
              </div>
            )
          })
        )}
      </div>
    </aside>
  )
})
