import { memo } from 'react'

type TxItem = {
  id: string
  ledger: number
  url: string
}

type Receipt = {
  payout: string
  refund: string
  fees: string
  tx: TxItem[]
}

type Props = {
  receipt?: Receipt | null
  sessionId?: string
  status: string
  unit?: string
  channel?: string
  channelUrl?: string | null
}

export const ReceiptCard = memo(function ReceiptCard({
  receipt,
  sessionId,
  status,
  unit,
  channel,
  channelUrl,
}: Props) {
  return (
    <>
      {receipt ? (
        <div className="receipt">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <strong className="font-mono text-xs uppercase tracking-wider text-emerald-300">
              Verified settlement · {unit}
            </strong>
            <span className="font-mono text-[11px] text-emerald-400/80">
              Channel balance 0
            </span>
          </div>
          <p className="font-mono text-sm text-zinc-100 tf-num mb-2.5">
            Paid <span className="text-emerald-300 font-semibold">{receipt.payout}</span>
            {' · '}Refunded <span className="text-zinc-200 font-semibold">{receipt.refund}</span>
            {' · '}Fees <span className="text-zinc-400">{receipt.fees}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {receipt.tx.map((t) => (
              <a
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0a0c0f]/80 border border-emerald-500/25 font-mono text-xs text-emerald-300 hover:border-emerald-400/50 hover:text-emerald-200 transition-colors"
                key={t.id}
                href={t.url}
                target="_blank"
                rel="noreferrer"
              >
                Ledger {t.ledger} ↗
              </a>
            ))}
          </div>
        </div>
      ) : sessionId ? (
        <p
          className={
            'receipt ' +
            (status === 'Unknown' ? 'receipt-warn' : 'receipt-pending')
          }
        >
          {status === 'Unknown'
            ? 'Confirmation missing. Reconcile the original transaction.'
            : 'Waiting for confirmed transfers.'}
        </p>
      ) : null}
      {channelUrl && channel ? (
        <div className="mt-3 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0a0c0f] border border-white/[0.07]">
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 flex-none">
            Channel
          </span>
          <a
            className="text-xs font-mono text-emerald-400/90 hover:text-emerald-300 underline decoration-emerald-500/40 underline-offset-2 break-all text-right"
            target="_blank"
            rel="noreferrer"
            href={channelUrl}
          >
            {channel}
          </a>
        </div>
      ) : null}
    </>
  )
})
