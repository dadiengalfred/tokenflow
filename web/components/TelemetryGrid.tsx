import { memo } from 'react'

type Props = {
  generated?: number | null
  received?: number | null
  acknowledged?: number | null
  unacknowledged?: number | null
  signed?: string | null
  accepted?: string | null
  unit?: string
}

export const TelemetryGrid = memo(function TelemetryGrid({
  generated,
  received,
  acknowledged,
  unacknowledged,
  signed,
  accepted,
  unit,
}: Props) {
  const items: Array<{ label: string; value: string | number; tone: string }> = [
    { label: 'Generated tokens', value: generated ?? '—', tone: 'text-zinc-100' },
    { label: 'Received', value: received ?? '—', tone: 'text-zinc-100' },
    { label: 'Acknowledged', value: acknowledged ?? '—', tone: 'text-emerald-400' },
    {
      label: 'Unacknowledged',
      value: unacknowledged ?? '—',
      tone:
        typeof unacknowledged === 'number' && unacknowledged > 0
          ? 'text-amber-400'
          : 'text-zinc-300',
    },
    {
      label: unit ? `Signed · ${unit}` : 'Signed',
      value: signed ?? '—',
      tone: 'text-zinc-100',
    },
    {
      label: unit ? `Accepted · ${unit}` : 'Accepted',
      value: accepted ?? '—',
      tone: 'text-emerald-400',
    },
  ]

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-4 border-t border-white/[0.08]">
      {items.map((item) => (
        <div
          key={item.label}
          className="tf-inset px-3.5 py-2.5 flex flex-col justify-between"
        >
          <small className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            {item.label}
          </small>
          <div className={`text-2xl font-semibold tracking-tight tabular-nums mt-1 ${item.tone}`}>
            {item.value}
          </div>
        </div>
      ))}
    </div>
  )
})
