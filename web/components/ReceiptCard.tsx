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
  replayStopped?: boolean
  sessionId?: string
  status: string
  unit?: string
  channel?: string
  channelUrl?: string | null
}

export const ReceiptCard = memo(function ReceiptCard({
  receipt,
  replayStopped,
  sessionId,
  status,
  unit,
  channel,
  channelUrl,
}: Props) {
  return (
    <div className="space-y-2.5">
      {receipt ? (
        <div className="receipt">
          <div className="flex items-center justify-between gap-2 mb-2">
            <strong className="font-mono text-[10.5px] uppercase tracking-wider text-emerald-300 truncate">
              Verified settlement · {unit}
            </strong>
            <span className="font-mono text-[10px] text-emerald-400/80 whitespace-nowrap">
              Bal 0
            </span>
          </div>
          <div className="space-y-1 font-mono text-xs text-zinc-200 tf-num mb-3">
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Paid</span>
              <span className="text-emerald-300 font-semibold">{receipt.payout}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Refunded</span>
              <span className="text-white font-semibold">{receipt.refund}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Fees</span>
              <span className="text-zinc-300">{receipt.fees}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {receipt.tx.map((t) => (
              <a
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#050608]/85 border border-emerald-500/25 font-mono text-[11px] text-emerald-300 hover:border-emerald-400/50 hover:text-emerald-200 transition-colors whitespace-nowrap"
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
          {replayStopped
            ? 'Replay stopped early. Play it to the end to see the recorded receipt.'
            : status === 'Unknown'
            ? 'Confirmation missing. Reconcile the original transaction.'
            : 'Waiting for Stellar to confirm transfers…'}
        </p>
      ) : (
        <div className="tf-inset p-3 text-xs text-zinc-500 leading-relaxed">
          Verified settlement receipt and Stellar Expert links will appear here once a channel
          closes.
        </div>
      )}

      {/* Channel Contract Card — truncates cleanly with ellipsis (...) */}
      <div className="tf-inset px-3 py-2.5">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            Soroban Channel
          </span>
          {channelUrl ? (
            <span className="text-[10px] font-mono text-emerald-400">Testnet ↗</span>
          ) : null}
        </div>
        {channelUrl && channel ? (
          <a
            title={channel}
            className="block text-xs font-mono text-zinc-200 hover:text-white underline decoration-white/25 underline-offset-2 truncate"
            target="_blank"
            rel="noreferrer"
            href={channelUrl}
          >
            {channel}
          </a>
        ) : (
          <div className="text-xs font-mono text-zinc-500 truncate">
            No active channel opened yet
          </div>
        )}
      </div>
    </div>
  )
})
