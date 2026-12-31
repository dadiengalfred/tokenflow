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
  chatStreaming?: boolean
}

export const PipelineRail = memo(function PipelineRail({
  status,
  running,
  hasReceipt,
  chatStreaming = false,
}: Props) {
  const active = stageIndex(status, hasReceipt)
  const isWarning = status === 'Unknown' || status === 'Refund pending' || status === 'Stopped'

  return (
    <div className="grid grid-cols-3 gap-1.5" aria-label="Settlement pipeline">
      {STAGES.map((step, idx) => {
        const done = active > idx || (active === 5 && idx === 5)
        const current = chatStreaming ? step.key === 'Generating' : active === idx && !done
        return (
          <div
            key={step.key}
            className={
              'flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-mono transition-colors min-w-0 ' +
              (done
                ? 'bg-white/[0.08] border-white/[0.2] text-white'
                : current
                  ? isWarning
                    ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                    : 'bg-white/[0.12] border-white/30 text-white'
                  : 'bg-[#0e1015] border-white/[0.06] text-zinc-500')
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
                        ? 'bg-white animate-pulse'
                        : 'bg-zinc-200'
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
