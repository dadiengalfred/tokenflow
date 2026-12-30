import { memo } from 'react'

type Props = {
  deposit?: string
  budget?: string
  signed?: string
  accepted?: string
  unit?: string
}

function pct(val: string | undefined, denom: number) {
  const n = Number(val)
  if (!Number.isFinite(n) || n <= 0 || denom <= 0) return 0
  return Math.min(100, (n / denom) * 100)
}

export const EscrowMeter = memo(function EscrowMeter({
  deposit,
  budget,
  signed,
  accepted,
  unit,
}: Props) {
  const dep = Number(deposit) || 1
  const capPct = pct(budget || deposit, dep)
  const signedPct = pct(signed, dep)
  const ackPct = pct(accepted, dep)

  return (
    <div className="tf-inset p-3">
      <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono text-zinc-400 mb-2">
        <span className="uppercase tracking-wider truncate">Escrow Meter</span>
        <span className="tf-num text-zinc-200 whitespace-nowrap">
          {accepted || '0.000'} / {budget || deposit || '1.000'}
        </span>
      </div>
      <div className="relative h-2 w-full rounded-full bg-white/[0.06] border border-white/[0.08] overflow-hidden">
        <div
          className="absolute inset-y-0 left-0 bg-white/[0.08] border-r border-white/25 transition-all duration-200"
          style={{ width: `${capPct}%` }}
        />
        <div
          className="absolute inset-y-0 left-0 bg-amber-400/50 transition-all duration-200"
          style={{ width: `${signedPct}%` }}
        />
        <div
          className="absolute inset-y-0 left-0 bg-white transition-all duration-200"
          style={{ width: `${ackPct}%` }}
        />
      </div>
      <div className="flex items-center justify-between gap-2 mt-2 text-[10px] font-mono text-zinc-500 tf-num">
        <span className="truncate">Accepted {accepted || '0.000'}</span>
        <span className="truncate">
          Deposit {deposit || '1.000'} {unit || 'XLM'}
        </span>
      </div>
    </div>
  )
})
