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
    { label: 'Generated', value: generated ?? 'N/A', tone: 'text-white' },
    { label: 'Received', value: received ?? 'N/A', tone: 'text-zinc-200' },
    { label: 'Acknowledged', value: acknowledged ?? 'N/A', tone: 'text-emerald-400' },
    {
      label: 'Unacked',
      value: unacknowledged ?? 'N/A',
      tone:
        typeof unacknowledged === 'number' && unacknowledged > 0
          ? 'text-amber-400'
          : 'text-zinc-400',
    },
    {
      label: unit ? `Signed (${unit})` : 'Signed',
      value: signed ?? 'N/A',
      tone: 'text-zinc-200',
    },
    {
      label: unit ? `Accepted (${unit})` : 'Accepted',
      value: accepted ?? 'N/A',
      tone: 'text-emerald-400',
    },
  ]

  return (
    <div className="grid grid-cols-2 gap-2">
      {items.map((item) => (
        <div
          key={item.label}
          className="tf-inset px-3 py-2.5 flex flex-col justify-between min-w-0"
        >
          <small
            title={item.label}
            className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 truncate"
          >
            {item.label}
          </small>
          <div
            className={`text-xl font-semibold tracking-tight tabular-nums truncate mt-1 ${item.tone}`}
          >
            {item.value}
          </div>
        </div>
      ))}
    </div>
  )
})
