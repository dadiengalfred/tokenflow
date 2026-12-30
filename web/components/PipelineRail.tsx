import { memo } from 'react'

const STAGES = [
  { key: 'Funding', label: 'Fund' },
  { key: 'Opening', label: 'Open' },
  { key: 'Generating', label: 'Stream' },
  { key: 'Awaiting ACK', label: 'ACK' },
  { key: 'Settling', label: 'Settle' },
  { key: 'Confirmed', label: 'Verified' },
] as const

function stageIndex(status: string, hasReceipt: boolean) {
  if (hasReceipt || status.includes('Confirmed') || status.includes('confirmed')) return 5
  if (status === 'Settling' || status === 'Refund pending') return 4
  if (status === 'Awaiting ACK') return 3
  if (status === 'Generating' || status === 'Receiving' || status === 'Stopped') return 2
  if (status === 'Uploading contract' || status === 'Opening channel') return 1
  if (status === 'Funding') return 0
  return -1
}

type Props = {
  status: string
  running: boolean
  hasReceipt: boolean
}

export const PipelineRail = memo(function PipelineRail({
  status,
  running,
  hasReceipt,
}: Props) {
  const active = stageIndex(status, hasReceipt)
  const isWarning = status === 'Unknown' || status === 'Refund pending' || status === 'Stopped'

  return (
    <div
      className="grid grid-cols-3 sm:grid-cols-6 gap-2 mb-5"
      aria-label="Settlement pipeline"
    >
      {STAGES.map((step, idx) => {
        const done = active > idx || (active === 5 && idx === 5)
        const current = active === idx && !done
        return (
          <div
            key={step.key}
            className={
              'flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-mono transition-colors ' +
              (done
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : current
                  ? isWarning
                    ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                    : 'bg-white/[0.06] border-white/20 text-zinc-100'
                  : 'bg-[#101216] border-white/[0.06] text-zinc-500')
            }
          >
            <span
              className={
                'w-1.5 h-1.5 rounded-full flex-none ' +
                (done
                  ? 'bg-emerald-400'
                  : current
                    ? isWarning
                      ? 'bg-amber-400'
                      : running
                        ? 'bg-emerald-400 animate-pulse'
                        : 'bg-zinc-300'
                    : 'bg-zinc-700')
              }
            />
            <span className="truncate">{step.label}</span>
          </div>
        )
      })}
    </div>
  )
})
