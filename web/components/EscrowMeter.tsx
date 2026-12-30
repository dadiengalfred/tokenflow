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
    <div className="tf-inset p-3.5 mt-4">
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 mb-2">
        <span className="uppercase tracking-wider">Escrow Authorization Meter</span>
        <span className="tf-num text-zinc-300">
          {accepted || '0.000'} / {budget || deposit || '1.000'} {unit || 'test XLM'} cap
        </span>
      </div>
      <div className="relative h-2.5 w-full rounded-full bg-zinc-900 border border-white/[0.08] overflow-hidden">
        {/* Spend cap zone */}
        <div
          className="absolute inset-y-0 left-0 bg-white/[0.05] border-r border-white/25 transition-all duration-200"
          style={{ width: `${capPct}%` }}
        />
        {/* Signed (in-flight or committed) */}
        <div
          className="absolute inset-y-0 left-0 bg-amber-400/45 transition-all duration-200"
          style={{ width: `${signedPct}%` }}
        />
        {/* Accepted (settleable cumulative voucher) */}
        <div
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-500 to-emerald-400 transition-all duration-200"
          style={{ width: `${ackPct}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] font-mono text-zinc-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-sm bg-emerald-400" />
          Accepted {accepted || '0.000'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-sm bg-amber-400/70" />
          Signed {signed || '0.000'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-sm bg-white/20" />
          Deposit {deposit || '1.000'} {unit || 'test XLM'}
        </span>
      </div>
    </div>
  )
})
