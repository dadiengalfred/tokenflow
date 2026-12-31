import { memo } from 'react'

export type ChannelLogEntry = {
  id: string
  turnNumber: number
  prompt: string
  status: string
  generated: number
  received: number
  acknowledged: number
  unacknowledged: number
  payout: string
  refund: string | null
  fees: string | null
  channel: string | null
  channelUrl: string | null
  closeLedger: number | null
  closeTxUrl: string | null
  confirmed: boolean
}

type Props = {
  entries: ChannelLogEntry[]
  activeId?: string
  unit?: string
  onSelect: (id: string) => void
}

function toStroops(xlm: string | null | undefined): bigint {
  if (!xlm) return 0n
  const clean = xlm.trim()
  if (!/^\d+(?:\.\d+)?$/.test(clean)) return 0n
  const [whole, frac = ''] = clean.split('.')
  const padded = (frac + '0000000').slice(0, 7)
  return BigInt(whole) * 10_000_000n + BigInt(padded)
}

function fromStroops(v: bigint): string {
  const whole = v / 10_000_000n
  const frac = String(v % 10_000_000n)
    .padStart(7, '0')
    .replace(/0{1,4}$/, '')
  return `${whole}.${frac}`
}

export const ChannelLogCard = memo(function ChannelLogCard({
  entries,
  activeId,
  unit = 'test XLM',
  onSelect,
}: Props) {
  if (entries.length === 0) return null

  let totalPaid = 0n
  let totalRefund = 0n
  let totalFees = 0n
  let totalAck = 0
  let totalGen = 0
  let confirmedCount = 0

  for (const e of entries) {
    totalPaid += toStroops(e.payout)
    if (e.refund != null) totalRefund += toStroops(e.refund)
    if (e.fees != null) totalFees += toStroops(e.fees)
    totalAck += e.acknowledged
    totalGen += e.generated
    if (e.confirmed) confirmedCount += 1
  }

  return (
    <div className="space-y-3">
      {/* Accumulated Totals Across All Channels in This Chat */}
      <div className="tf-inset p-3">
        <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-white/[0.06] font-mono text-[10px] uppercase tracking-wider">
          <span className="text-zinc-300 font-semibold">
            Accumulated · {entries.length} {entries.length === 1 ? 'Channel' : 'Channels'}
          </span>
          <span className="text-zinc-500 tf-num">
            {confirmedCount}/{entries.length} settled
          </span>
        </div>

        <div className="space-y-1 font-mono text-xs tf-num">
          <div className="flex justify-between gap-2">
            <span className="text-zinc-400">Total Paid</span>
            <span className="text-emerald-400 font-semibold">
              {fromStroops(totalPaid)} {unit}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-400">Total Refunded</span>
            <span className="text-zinc-200">
              {fromStroops(totalRefund)} {unit}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-400">Total Tokens</span>
            <span className="text-zinc-200">
              {totalAck}/{totalGen} acked
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Total Fees</span>
            <span className="text-zinc-400">
              {fromStroops(totalFees)} {unit}
            </span>
          </div>
        </div>
      </div>

      {/* Per-Turn On-Chain Transaction Log */}
      <div>
        <div className="flex items-center justify-between px-0.5 mb-2">
          <span className="text-[10px] font-mono uppercase tracking-[0.15em] text-zinc-500">
            Transaction Log
          </span>
          <span className="text-[10px] font-mono text-zinc-600 tf-num">
            Click to inspect
          </span>
        </div>

        <div className="space-y-1.5 max-h-[240px] overflow-y-auto pr-0.5">
          {[...entries].reverse().map((entry) => {
            const isActive = entry.id === activeId
            return (
              <div
                key={entry.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelect(entry.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelect(entry.id)
                  }
                }}
                className={
                  'px-2.5 py-2 rounded-xl border transition-colors cursor-pointer select-none ' +
                  (isActive
                    ? 'bg-white/[0.08] border-emerald-500/40'
                    : 'bg-[#0b0d12] border-white/[0.06] hover:border-white/[0.16] hover:bg-white/[0.04]')
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={
                        'w-1.5 h-1.5 rounded-full flex-none ' +
                        (entry.confirmed ? 'bg-emerald-400' : 'bg-white animate-pulse')
                      }
                    />
                    <span className="font-mono text-[11px] font-medium text-white truncate">
                      Turn {entry.turnNumber}
                    </span>
                    <span className="text-[11px] text-zinc-400 truncate">
                      · {entry.prompt}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-emerald-400 tf-num whitespace-nowrap">
                    {entry.payout} XLM
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 mt-1 pl-3 font-mono text-[10px] text-zinc-500 tf-num">
                  <span>
                    {entry.acknowledged}/{entry.generated} tok
                    {entry.refund != null ? ` · ${entry.refund} ref` : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    {entry.closeLedger && entry.closeTxUrl ? (
                      <a
                        href={entry.closeTxUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-zinc-300 hover:text-white hover:underline whitespace-nowrap"
                      >
                        L{entry.closeLedger} ↗
                      </a>
                    ) : entry.channel && entry.channelUrl ? (
                      <a
                        href={entry.channelUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-zinc-400 hover:text-white hover:underline whitespace-nowrap"
                      >
                        {entry.channel.slice(0, 6)}… ↗
                      </a>
                    ) : (
                      <span>{entry.status}</span>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
})
