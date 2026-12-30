import Head from 'next/head'
import Link from 'next/link'
import data from '../lib/recorded-data.json'

function shortHex(s: string, head = 10, tail = 8) {
  if (!s || s.length <= head + tail + 3) return s
  return `${s.slice(0, head)}…${s.slice(-tail)}`
}

function xlmFromStroops(stroops: string | number, minDec = 3) {
  const v = BigInt(stroops)
  const whole = v / 10_000_000n
  const frac = String(v % 10_000_000n)
    .padStart(7, '0')
    .replace(/0+$/, '')
    .padEnd(minDec, '0')
  return `${whole}.${frac}`
}

const story = data.runs.story
const watch = data.runs.watch
const agg = data.aggregate as Record<
  string,
  { n: number; excess: string; unpaid: number; medianMs: number }
>
const closeTx = story.transactions[story.transactions.length - 1]
const paidPct = (story.payoutStroops / 10_000_000) * 100
const refundPct = (story.refundStroops / 10_000_000) * 100
const signedBatches = story.batches.filter((b) => b.paid).length

const storyMeta = [
  ['01 · Contract Upload', 'Reported upload ID only'],
  ['02 · Open Channel', '1.000 XLM escrowed'],
  ['03 · Close & Refund', '0.050 paid · 0.950 refunded'],
] as const

const watchMeta = [
  ['01 · Buyer Initiates Close', 'Ledger 6,506,634 · starts deadline window'],
  ['02 · Watcher Settles 0.075 XLM', 'Ledger 6,506,635 · 15 ledgers before expiry'],
  ['03 · Buyer Claims 0.925 XLM Refund', 'Ledger 6,506,652 · after deadline 6,506,650'],
] as const

export default function LandingPage() {
  return (
    <>
      <Head>
        <title>TokenFlow · Interruption-Safe Metered AI Inference on Stellar</title>
        <meta
          name="description"
          content="Batch-acknowledged AI inference billing settled over Soroban one-way payment channels on Stellar Testnet."
        />
      </Head>

      <div className="min-h-[100dvh] flex flex-col">
        {/* Sticky Topbar */}
        <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#08090a]/85 backdrop-blur-md">
          <div className="max-w-[1160px] mx-auto px-5 sm:px-6 h-[58px] flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex-none">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M2.5 4.25h11M2.5 8h7.5M2.5 11.75h4.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <circle cx="12.5" cy="10.75" r="2.25" fill="currentColor" />
                </svg>
              </div>
              <span className="text-[15px] font-semibold tracking-tight text-zinc-100">
                TokenFlow
              </span>
              <span className="hidden sm:inline text-zinc-600 font-mono text-xs">/</span>
              <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400 bg-[#12151a] border border-white/[0.08] px-2.5 py-1 rounded-full whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,.75)]" />
                Stellar Testnet · Protocol {story.protocolVersion}
              </span>
            </div>

            <nav className="flex items-center gap-1" aria-label="Primary">
              <a
                href="#problem"
                className="hidden md:inline-block text-[13px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-[#12151a] px-2.5 py-1.5 rounded-lg transition-colors"
              >
                Problem &amp; Solution
              </a>
              <a
                href="#ack"
                className="hidden md:inline-block text-[13px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-[#12151a] px-2.5 py-1.5 rounded-lg transition-colors"
              >
                ACK Chain
              </a>
              <a
                href="#onchain"
                className="hidden md:inline-block text-[13px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-[#12151a] px-2.5 py-1.5 rounded-lg transition-colors"
              >
                On-Chain
              </a>
              <a
                href="#watch"
                className="hidden md:inline-block text-[13px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-[#12151a] px-2.5 py-1.5 rounded-lg transition-colors"
              >
                Watcher
              </a>
              <a
                href="#policy"
                className="hidden md:inline-block text-[13px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-[#12151a] px-2.5 py-1.5 rounded-lg transition-colors"
              >
                Policy
              </a>
              <a
                href="#verify"
                className="hidden md:inline-block text-[13px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-[#12151a] px-2.5 py-1.5 rounded-lg transition-colors"
              >
                Verify
              </a>
              <Link
                href="/dashboard"
                className="ml-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 hover:text-emerald-200 transition-colors whitespace-nowrap"
              >
                Live Dashboard →
              </Link>
            </nav>
          </div>
        </header>

        <main className="max-w-[1160px] w-full mx-auto px-5 sm:px-6 pt-10 pb-20 flex-1">
          {/* Asymmetric Executive Hero — Problem & Thesis + Live Testnet Proof */}
          <section className="grid lg:grid-cols-[1.14fr_0.96fr] gap-7 items-stretch mb-14">
            <div className="flex flex-col justify-center py-2">
              <div className="inline-flex items-center gap-2 self-start font-mono text-[11px] uppercase tracking-widest text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1.5 rounded-full mb-5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,.75)]" />
                Built on Stellar · Designed for the Agentic Economy
              </div>

              <h1 className="text-[38px] sm:text-[52px] font-semibold leading-[1.04] tracking-[-0.04em] text-zinc-100 mb-4">
                Pay for the output.
                <span className="block text-zinc-400">
                  Not the <em className="not-italic text-emerald-400">interruption.</em>
                </span>
              </h1>

              <p className="text-[15px] leading-relaxed text-zinc-300 max-w-[56ch] mb-3.5 font-medium">
                Pay for the intelligence you receive, not the output you never get.
              </p>

              <p className="text-[14.5px] leading-relaxed text-zinc-400 max-w-[56ch] mb-6">
                AI streams can fail, connections can drop, and requests can be interrupted.
                TokenFlow introduces interruption-safe, usage-based payments on Stellar, where AI
                agents and inference providers settle payments in verified, acknowledged batches
                rather than relying on maximum upfront authorization. When a stream stops, only
                acknowledged output is eligible for payment, and unused funds are returned to the
                buyer — creating a transparent and predictable experience for both sides.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 mb-5">
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] text-[13.5px] font-semibold tracking-tight text-[#03150e] bg-emerald-400 hover:bg-emerald-300 shadow-[0_0_0_1px_rgba(52,211,153,.45),0_12px_30px_-8px_rgba(16,185,129,.45)] transition-colors"
                >
                  Explore TokenFlow →
                </Link>
                <a
                  href="#ack"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] text-[13.5px] font-medium text-zinc-100 bg-[#12151a] border border-white/[0.15] hover:bg-[#171b22] transition-colors"
                >
                  View Testnet Proof ↓
                </a>
                <a
                  href={`https://stellar.expert/explorer/testnet/tx/${closeTx.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[10px] text-[13.5px] font-medium text-zinc-300 bg-[#12151a] border border-white/[0.12] hover:text-zinc-100 hover:bg-[#171b22] transition-colors"
                >
                  Verify close tx ↗
                </a>
              </div>

              <p className="text-xs text-zinc-500 max-w-[56ch] leading-relaxed border-l-2 border-white/[0.15] pl-3">
                Recorded {story.model} session ({story.id.slice(0, 8)}): {story.generated} tokens
                generated, {story.acknowledged} acknowledged across {signedBatches} signed batches
                × 25 tokens × 0.001 XLM. Provider bounds unpaid risk to at most one unacknowledged
                offer.
              </p>
            </div>

            {/* Right Settlement Instrument Panel */}
            <aside
              className="tf-panel-elevated p-5 sm:p-6 flex flex-col justify-between gap-4"
              aria-label="Settlement summary"
            >
              <div className="flex items-center justify-between gap-3 flex-wrap pb-3.5 border-b border-white/[0.08]">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Live Testnet Proof · {story.generated} Gen / {story.acknowledged} Paid
                </span>
                <span className="badge badge-ok">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Confirmed · Ledger {closeTx.ledger.toLocaleString()}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="tf-inset p-3.5">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                    Settled to Provider
                  </div>
                  <div className="text-2xl font-semibold tracking-tight text-emerald-400 tf-num">
                    {story.payout} XLM
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500 mt-1 tf-num">
                    {story.payoutStroops.toLocaleString()} stroops · {paidPct.toFixed(1)}% of escrow
                  </div>
                </div>
                <div className="tf-inset p-3.5">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                    Refunded to Buyer
                  </div>
                  <div className="text-2xl font-semibold tracking-tight text-zinc-100 tf-num">
                    {story.refund} XLM
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500 mt-1 tf-num">
                    {story.refundStroops.toLocaleString()} stroops · {refundPct.toFixed(1)}% returned
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-baseline text-xs text-zinc-400 gap-2 flex-wrap">
                  <span>Escrow conservation</span>
                  <span className="font-mono tf-num">1.000 XLM deposited · 0.000 remaining</span>
                </div>
                <div
                  className="h-2.5 w-full rounded-full overflow-hidden bg-[#171b22] border border-white/[0.08] flex"
                  role="img"
                  aria-label="5 percent settled to provider, 95 percent refunded to buyer"
                >
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-emerald-400 shadow-[0_0_12px_rgba(16,185,129,.5)]"
                    style={{ width: `${paidPct.toFixed(2)}%` }}
                  />
                  <div
                    className="h-full bg-slate-400/25"
                    style={{ width: `${refundPct.toFixed(2)}%` }}
                  />
                </div>
                <div className="flex justify-between gap-3 flex-wrap font-mono text-[11px] text-zinc-500 tf-num">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-emerald-400" />
                    Paid {story.payout} XLM
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-slate-400/45" />
                    Refunded {story.refund} XLM
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="tf-inset p-3">
                  <b className="block text-2xl font-semibold tracking-tight text-zinc-100 tf-num">
                    {story.generated}
                  </b>
                  <span className="text-xs text-zinc-400">Generated</span>
                </div>
                <div className="tf-inset p-3">
                  <b className="block text-2xl font-semibold tracking-tight text-emerald-400 tf-num">
                    {story.acknowledged}
                  </b>
                  <span className="text-xs text-zinc-400">Acknowledged</span>
                </div>
                <div className="tf-inset p-3">
                  <b className="block text-2xl font-semibold tracking-tight text-amber-400 tf-num">
                    {story.unacknowledged}
                  </b>
                  <span className="text-xs text-zinc-400">Unacknowledged</span>
                </div>
              </div>

              <div className="flex justify-between items-center gap-3 flex-wrap pt-3 border-t border-white/[0.08] font-mono text-xs text-zinc-500 tf-num">
                <span>Network fees (separate from cap)</span>
                <strong className="text-zinc-300 font-semibold">{story.fees} test XLM</strong>
              </div>
            </aside>
          </section>

          {/* Problem Statement & Solution */}
          <section className="mb-14 scroll-mt-20" id="problem">
            <div className="flex items-end justify-between gap-4 flex-wrap mb-5 pb-3.5 border-b border-white/[0.08]">
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-emerald-400 mb-1.5">
                  00 · Why TokenFlow Exists
                </div>
                <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-zinc-100">
                  The streaming payment mismatch — and how we bound it
                </h2>
              </div>
              <p className="text-[13.5px] text-zinc-400 max-w-[46ch]">
                Built for autonomous agents and AI inference APIs where streams can drop, stall, or
                be canceled mid-response.
              </p>
            </div>

            <div className="grid lg:grid-cols-2 gap-5">
              {/* Problem Panel */}
              <div className="rounded-2xl border border-amber-500/25 bg-gradient-to-b from-amber-500/[0.045] to-[#0d0f12] p-5 sm:p-6 flex flex-col justify-between gap-5">
                <div>
                  <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-white/[0.08] mb-4">
                    <span className="font-mono text-xs font-semibold uppercase tracking-wider text-amber-400">
                      The Problem
                    </span>
                    <span className="badge badge-warn">Unbounded Exposure</span>
                  </div>
                  <h3 className="text-xl font-semibold tracking-[-0.025em] text-zinc-100 mb-2.5">
                    Interrupted AI streams break both prepay and postpay.
                  </h3>
                  <p className="text-sm text-zinc-400 leading-relaxed mb-4">
                    Interrupted AI streams can leave buyers paying for unacknowledged output and
                    providers exposed to unpaid work:
                  </p>
                  <div className="space-y-2.5">
                    <div className="tf-inset p-3.5 border-l-2 border-l-amber-500">
                      <div className="text-xs font-mono uppercase tracking-wider text-amber-300 mb-1">
                        Advance Max Authorization
                      </div>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        The buyer signs the full <span className="font-mono text-zinc-100">1.000 XLM</span> cap
                        up front. If the connection drops after 50 tokens, a maximum fallback can
                        exceed acknowledged usage by <span className="font-mono text-amber-300">95%</span>.
                      </p>
                    </div>
                    <div className="tf-inset p-3.5 border-l-2 border-l-amber-500/60">
                      <div className="text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1">
                        Pay-After-Completion
                      </div>
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        Waiting until end-of-stream for a signature leaves the provider generating
                        an entire response with zero cryptographic claim if the client disappears.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="pt-3 border-t border-white/[0.08] font-mono text-xs text-zinc-500">
                  Failure mode: no deterministic stopping point when a live stream breaks.
                </div>
              </div>

              {/* Solution Panel */}
              <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-b from-emerald-500/[0.05] to-[#0d0f12] p-5 sm:p-6 flex flex-col justify-between gap-5">
                <div>
                  <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-white/[0.08] mb-4">
                    <span className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400">
                      The Solution
                    </span>
                    <span className="badge badge-ok">Bounded Batch ACKs</span>
                  </div>
                  <h3 className="text-xl font-semibold tracking-[-0.025em] text-zinc-100 mb-2.5">
                    Intelligent payments that stop when inference stops.
                  </h3>
                  <p className="text-sm text-zinc-400 leading-relaxed mb-4">
                    TokenFlow introduces a new approach to AI micropayments using Stellar payment
                    channels. Instead of authorizing the maximum cost of a request upfront, users
                    authorize payments incrementally as they acknowledge batches of generated output.
                    Each acknowledgment creates a verifiable payment commitment, allowing the
                    provider to settle earned funds while the buyer recovers the unused deposit.
                  </p>
                  <div className="space-y-2.5">
                    <div className="tf-inset p-3.5 flex gap-3 items-start">
                      <span className="font-mono text-xs font-semibold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 rounded-md px-1.5 py-0.5 flex-none">
                        01
                      </span>
                      <div>
                        <div className="text-xs font-semibold text-zinc-100">
                          Single Soroban Escrow Deposit
                        </div>
                        <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                          Buyer locks <span className="font-mono text-zinc-200">1.000 XLM</span> once
                          with a strict spend cap. All batch payments happen off-chain via signed
                          cumulative vouchers.
                        </p>
                      </div>
                    </div>
                    <div className="tf-inset p-3.5 flex gap-3 items-start">
                      <span className="font-mono text-xs font-semibold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 rounded-md px-1.5 py-0.5 flex-none">
                        02
                      </span>
                      <div>
                        <div className="text-xs font-semibold text-zinc-100">
                          Cryptographic Batch Verification
                        </div>
                        <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                          Provider offers ≤ 25 tokens at a time. The client checks exact token IDs
                          and SHA-256 text digest before signing the next cumulative increment
                          (<span className="font-mono text-emerald-300">0.025 → 0.050 XLM</span>).
                        </p>
                      </div>
                    </div>
                    <div className="tf-inset p-3.5 flex gap-3 items-start">
                      <span className="font-mono text-xs font-semibold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 rounded-md px-1.5 py-0.5 flex-none">
                        03
                      </span>
                      <div>
                        <div className="text-xs font-semibold text-zinc-100">
                          Interruption-Safe Close &amp; Refund
                        </div>
                        <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                          Stop anytime: the channel settles the highest valid ACK on chain
                          (<span className="font-mono text-emerald-300">0.050 XLM</span> paid,{' '}
                          <span className="font-mono text-zinc-200">0.950 XLM</span> refunded).
                          Provider risks at most one unpaid batch.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="pt-3 border-t border-white/[0.08] font-mono text-xs text-emerald-400/90">
                  Result: 0 excess authorization for buyer · ≤ 1 batch max unpaid risk for provider.
                </div>
              </div>
            </div>
          </section>

          {/* 01 · Cryptographic Batch Ledger */}
          <section className="mb-14 scroll-mt-20" id="ack">
            <div className="flex items-end justify-between gap-4 flex-wrap mb-5 pb-3.5 border-b border-white/[0.08]">
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-emerald-400 mb-1.5">
                  01 · Cryptographic Batch Ledger
                </div>
                <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-zinc-100">
                  Follow the acknowledgments
                </h2>
              </div>
              <p className="text-[13.5px] text-zinc-400 max-w-[46ch]">
                Each batch binds exact token IDs, UTF-8 text digest, and cumulative voucher stroops
                with dual Ed25519 signatures before the next batch is generated.
              </p>
            </div>

            <div className="relative flex flex-col gap-4 pl-6 sm:pl-7 before:content-[''] before:absolute before:left-[9px] before:top-6 before:bottom-6 before:w-px before:bg-gradient-to-b before:from-emerald-500/35 before:via-emerald-500/35 before:to-amber-500/35">
              {story.batches.map((b) => {
                const prevS = Number(b.previous)
                const amtS = Number(b.amount)
                const deltaS = b.paid ? amtS - prevS : 0
                return (
                  <article
                    key={b.index}
                    className={
                      'relative rounded-[15px] border p-5 transition-colors ' +
                      (b.paid
                        ? 'bg-[#0d0f12] border-white/[0.08] hover:border-white/[0.15]'
                        : 'bg-gradient-to-b from-amber-500/[0.045] to-[#0d0f12] border-amber-500/30')
                    }
                  >
                    {/* Timeline Node */}
                    <span
                      className={
                        'absolute -left-[22px] sm:-left-[24px] top-6 w-[11px] h-[11px] rounded-full border-2 border-[#08090a] ' +
                        (b.paid
                          ? 'bg-emerald-400 shadow-[0_0_0_3px_rgba(16,185,129,.15)]'
                          : 'bg-[#08090a] border-amber-400 shadow-[0_0_0_3px_rgba(245,158,11,.15)]')
                      }
                    />

                    <div className="flex items-center justify-between gap-3 flex-wrap mb-3.5">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-100">
                          Batch {String(b.index).padStart(2, '0')} · {b.units} tokens
                        </span>
                        {b.paid ? (
                          <span className="badge badge-ok">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                            Signed &amp; ACKed
                          </span>
                        ) : (
                          <span className="badge badge-warn">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                            Interrupted · No Signature
                          </span>
                        )}
                      </div>

                      <div className="text-right tf-num">
                        <div
                          className={
                            'text-[17px] font-semibold tracking-tight ' +
                            (b.paid ? 'text-emerald-400' : 'text-amber-400')
                          }
                        >
                          {b.paid
                            ? `${xlmFromStroops(amtS)} XLM cumulative`
                            : '0.000 XLM delta · Halted'}
                        </div>
                        <div className="font-mono text-[11.5px] text-zinc-500">
                          {b.paid
                            ? `+${xlmFromStroops(deltaS)} XLM (${deltaS.toLocaleString()} stroops)`
                            : `${b.units} offered tokens · unsigned`}
                        </div>
                      </div>
                    </div>

                    <div
                      className={
                        'bg-[#12151a] border border-white/[0.08] border-l-2 rounded-[10px] px-4 py-3.5 font-mono text-[14.5px] leading-7 whitespace-pre-wrap break-words mb-3.5 ' +
                        (b.paid
                          ? 'border-l-emerald-500 text-zinc-100'
                          : 'border-l-amber-500 text-zinc-400')
                      }
                    >
                      {b.text}
                    </div>

                    <div className="flex items-center justify-between gap-3 flex-wrap font-mono text-xs text-zinc-500 mb-2">
                      <div className="flex gap-4 flex-wrap">
                        <span>
                          digest <strong className="text-zinc-300 font-medium">{shortHex(b.digest, 12, 8)}</strong>
                        </span>
                        <span>
                          tokens <strong className="text-zinc-300 font-medium">{b.ids.length || b.units}</strong>
                        </span>
                        <span>
                          eof <strong className="text-zinc-300 font-medium">{b.eof ? 'true' : 'false'}</strong>
                        </span>
                      </div>
                      <span>{b.paid ? 'Ed25519 verified' : 'unsigned offer'}</span>
                    </div>

                    <details className="border-t border-white/[0.08] mt-2 pt-2.5 group">
                      <summary
                        className={
                          'cursor-pointer list-none flex items-center justify-between gap-2 font-mono text-[13px] font-medium py-1 select-none ' +
                          (b.paid ? 'text-emerald-400' : 'text-amber-400')
                        }
                      >
                        <span>
                          {b.paid
                            ? 'Inspect signed ACK, token IDs & raw proof'
                            : 'Inspect unaccepted offer & token IDs'}
                        </span>
                        <span className="w-[22px] h-[22px] rounded-md bg-[#12151a] border border-white/[0.08] grid place-items-center text-zinc-400 text-sm">
                          +
                        </span>
                      </summary>
                      <div className="mt-3 space-y-3">
                        <div className="grid sm:grid-cols-2 gap-2">
                          <div className="tf-inset p-3">
                            <div className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
                              SHA-256 Digest
                            </div>
                            <div className="font-mono text-xs text-zinc-200 break-all">
                              {b.digest}
                            </div>
                          </div>
                          <div className="tf-inset p-3">
                            <div className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
                              Cumulative Authorization
                            </div>
                            <div className="font-mono text-xs text-zinc-200">
                              {b.paid
                                ? `${amtS.toLocaleString()} stroops (${xlmFromStroops(amtS)} XLM)`
                                : 'Not signed (prior 500,000 stroops stands)'}
                            </div>
                          </div>
                          <div className="tf-inset p-3">
                            <div className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
                              {b.paid ? 'Ed25519 Binding Sig' : 'Settlement Impact'}
                            </div>
                            <div className="font-mono text-xs text-zinc-200 break-all">
                              {b.paid && b.binding
                                ? shortHex(b.binding, 18, 12)
                                : '0 stroops added · excluded from final close'}
                            </div>
                          </div>
                          <div className="tf-inset p-3">
                            <div className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
                              {b.paid ? 'Soroban Voucher Sig' : 'Challenge Realm'}
                            </div>
                            <div className="font-mono text-xs text-zinc-200 break-all">
                              {b.paid && b.signature
                                ? shortHex(b.signature, 18, 12)
                                : 'tokenflow.local · never acknowledged'}
                            </div>
                          </div>
                        </div>

                        {b.ids.length > 0 && b.pieces.length === b.ids.length ? (
                          <div>
                            <div className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1.5">
                              Verified Qwen2.5 Token IDs ({b.ids.length})
                            </div>
                            <div className="flex flex-wrap gap-1.5 tf-inset p-2.5">
                              {b.ids.map((tid, idx) => (
                                <span
                                  key={`${tid}-${idx}`}
                                  className="inline-flex items-center gap-1.5 bg-[#171b22] border border-white/[0.08] rounded-md px-2 py-0.5 font-mono text-[11.5px] text-zinc-200"
                                >
                                  <i className="not-italic text-zinc-500 text-[10px]">{tid}</i>
                                  {b.pieces[idx].replace(/\n/g, '↵').replace(/ /g, '·')}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        <pre className="bg-[#060708] border border-white/[0.08] rounded-[10px] p-3.5 font-mono text-[11.5px] leading-relaxed text-zinc-300 whitespace-pre-wrap break-words max-h-[340px] overflow-y-auto">
                          {JSON.stringify(b.raw, null, 2)}
                        </pre>
                      </div>
                    </details>
                  </article>
                )
              })}
            </div>
          </section>

          {/* 02 & 03 · On-Chain Proof + Offline Watcher */}
          <section className="grid lg:grid-cols-2 gap-5 mb-14">
            <div className="tf-panel p-5 sm:p-6 scroll-mt-20" id="onchain">
              <div className="flex items-center justify-between gap-2 flex-wrap pb-3.5 border-b border-white/[0.08]">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  02 · On-Chain Record
                </span>
                <div className="flex items-center gap-2">
                  <span className="badge badge-ok">Qwen2.5 Session</span>
                  <Link
                    href="/dashboard?run=story"
                    className="font-mono text-[11px] text-emerald-400 hover:text-emerald-300"
                  >
                    Replay →
                  </Link>
                </div>
              </div>

              <code className="block font-mono text-xs text-zinc-200 bg-[#12151a] border border-white/[0.08] rounded-[9px] px-3 py-2.5 break-all my-4">
                {story.channel}
              </code>

              <div className="space-y-2.5">
                {story.transactions.map((t, i) => (
                  <div
                    key={t.id}
                    className="bg-[#12151a] border border-white/[0.08] hover:border-white/[0.15] rounded-[11px] px-3.5 py-3 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
                      <span className="text-[13px] font-semibold text-zinc-100">
                        {storyMeta[i][0]}
                      </span>
                      <span className="font-mono text-[11.5px] text-zinc-500 tf-num">
                        Ledger {t.ledger.toLocaleString()} · fee {xlmFromStroops(t.fee, 7)} XLM ·{' '}
                        {storyMeta[i][1]}
                      </span>
                    </div>
                    <a
                      className="block font-mono text-xs text-emerald-400 hover:text-emerald-300 hover:underline break-all"
                      href={`https://stellar.expert/explorer/testnet/tx/${t.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t.id} ↗
                    </a>
                  </div>
                ))}
              </div>

              <div className="mt-4 px-3.5 py-3 rounded-[10px] bg-emerald-500/10 border border-emerald-500/30 font-mono text-xs text-emerald-300">
                Verified transfer conservation: 1.0000000 XLM escrowed → 0.0500000 provider +
                0.9500000 buyer · channel balance 0
              </div>
            </div>

            <div className="tf-panel p-5 sm:p-6 scroll-mt-20" id="watch">
              <div className="flex items-center justify-between gap-2 flex-wrap pb-3.5 border-b border-white/[0.08]">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  03 · Gateway Offline · Fixture
                </span>
                <div className="flex items-center gap-2">
                  <span className="badge">Independent Watcher</span>
                  <Link
                    href="/dashboard?run=watch"
                    className="font-mono text-[11px] text-emerald-400 hover:text-emerald-300"
                  >
                    Replay →
                  </Link>
                </div>
              </div>

              <p className="text-[13.5px] text-zinc-400 mt-3.5 leading-relaxed">
                Three deterministic batches. While the gateway stayed offline, the buyer initiated
                unilateral close at ledger 6,506,634. An independent watcher settled 0.075 XLM one
                ledger later — 15 ledgers before deadline — and the buyer recovered 0.925 XLM.
                Controlled test only.
              </p>

              <code className="block font-mono text-xs text-zinc-200 bg-[#12151a] border border-white/[0.08] rounded-[9px] px-3 py-2.5 break-all my-3.5">
                {watch.channel}
              </code>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                {[
                  ['6,506,634', 'Buyer initiates close', false],
                  ['6,506,635', 'Watcher settles 0.075', true],
                  ['6,506,650', 'Waiting deadline', false],
                  ['6,506,652', 'Buyer refunds 0.925', true],
                ].map(([ledger, label, hit]) => (
                  <div
                    key={String(ledger)}
                    className={
                      'rounded-[9px] border p-2.5 ' +
                      (hit
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : 'bg-[#12151a] border-white/[0.08]')
                    }
                  >
                    <b
                      className={
                        'block font-mono text-xs font-semibold tf-num ' +
                        (hit ? 'text-emerald-400' : 'text-zinc-100')
                      }
                    >
                      {ledger}
                    </b>
                    <span className="block text-[11px] text-zinc-500 mt-0.5 leading-snug">
                      {label}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-2.5">
                {watch.transactions.slice(2).map((t, i) => (
                  <div
                    key={t.id}
                    className="bg-[#12151a] border border-white/[0.08] hover:border-white/[0.15] rounded-[11px] px-3.5 py-3 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
                      <span className="text-[13px] font-semibold text-zinc-100">
                        {watchMeta[i][0]}
                      </span>
                      <span className="font-mono text-[11.5px] text-zinc-500">
                        {watchMeta[i][1]}
                      </span>
                    </div>
                    <a
                      className="block font-mono text-xs text-emerald-400 hover:text-emerald-300 hover:underline break-all"
                      href={`https://stellar.expert/explorer/testnet/tx/${t.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t.id} ↗
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* 04 · Policy Exposure Analysis */}
          <section className="mb-14 scroll-mt-20" id="policy">
            <div className="tf-panel p-5 sm:p-6">
              <div className="flex items-end justify-between gap-4 flex-wrap">
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-emerald-400 mb-1.5">
                    04 · Exposure Analysis
                  </div>
                  <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-zinc-100">
                    What if the buyer authorized the maximum?
                  </h2>
                </div>
                <span className="badge">48 Local Observations</span>
              </div>

              <p className="text-sm text-zinc-400 mt-3 max-w-[74ch] leading-relaxed">
                Under an advance maximum fallback, authorization can remain at the full 1.000 XLM
                cap if a stream breaks before a final signature. This recorded run authorized only
                0.050 XLM. The harness below models a documented policy locally; it measures no
                upstream service or actual overcharge.
              </p>

              <div className="space-y-3 my-5">
                <div className="tf-inset p-4">
                  <div className="flex justify-between items-baseline gap-2 flex-wrap mb-2">
                    <span className="text-[13.5px] font-semibold text-zinc-100">
                      Reference advance maximum fallback
                    </span>
                    <span className="font-mono text-[13px] font-semibold text-amber-400 tf-num">
                      1.000 XLM exposed (100%)
                    </span>
                  </div>
                  <div className="h-2 bg-[#171b22] rounded-full overflow-hidden">
                    <div className="h-full w-full bg-gradient-to-r from-amber-500/60 to-amber-400" />
                  </div>
                </div>

                <div className="tf-inset p-4">
                  <div className="flex justify-between items-baseline gap-2 flex-wrap mb-2">
                    <span className="text-[13.5px] font-semibold text-zinc-100">
                      TokenFlow acknowledged batch billing (recorded run)
                    </span>
                    <span className="font-mono text-[13px] font-semibold text-emerald-400 tf-num">
                      {story.payout} XLM authorized ({paidPct.toFixed(1)}%) · {story.refund} XLM
                      never signed over
                    </span>
                  </div>
                  <div className="h-2 bg-[#171b22] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-emerald-400 min-w-[10px]"
                      style={{ width: `${paidPct.toFixed(2)}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto border border-white/[0.08] rounded-[11px] mb-3">
                <table className="w-full border-collapse text-[13px] tf-num">
                  <thead>
                    <tr className="bg-[#12151a] border-b border-white/[0.08] font-mono text-[11px] uppercase tracking-wider text-zinc-500">
                      <th className="text-left px-3 py-2.5 font-semibold">Scenario / Policy</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Runs</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Excess Auth</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Unpaid Tokens</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Median Local</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(agg).map(([key, vals]) => {
                      const exInt = Number(vals.excess)
                      return (
                        <tr key={key} className="border-b border-white/[0.07] last:border-none">
                          <td className="px-3 py-2.5 font-mono text-xs text-zinc-100">{key}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-zinc-400">
                            {vals.n}
                          </td>
                          <td
                            className={
                              'px-3 py-2.5 text-right font-mono ' +
                              (exInt > 0 ? 'text-amber-400' : 'text-emerald-400')
                            }
                          >
                            {exInt.toLocaleString()} ({xlmFromStroops(exInt)} XLM)
                          </td>
                          <td
                            className={
                              'px-3 py-2.5 text-right font-mono ' +
                              (vals.unpaid > 0 ? 'text-amber-400' : 'text-zinc-400')
                            }
                          >
                            {vals.unpaid}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-zinc-400">
                            {vals.medianMs.toFixed(2)} ms
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <details className="border-t border-white/[0.08] pt-2.5">
                <summary className="cursor-pointer list-none flex items-center justify-between gap-2 font-mono text-[13px] font-medium text-emerald-400 py-1 select-none">
                  <span>Local policy harness · 48 observations (raw aggregate JSON)</span>
                  <span className="w-[22px] h-[22px] rounded-md bg-[#12151a] border border-white/[0.08] grid place-items-center text-zinc-400 text-sm">
                    +
                  </span>
                </summary>
                <div className="mt-3 space-y-2.5">
                  <p className="text-xs text-zinc-500 leading-relaxed">
                    Six repeats per policy and scenario. Median local time in milliseconds, excess
                    authorization in stroops, unpaid delivery in tokens. Fees and inference
                    excluded. The interruption case stops at 25 acknowledged tokens, earlier than
                    the 50-token recording.
                  </p>
                  <pre className="bg-[#060708] border border-white/[0.08] rounded-[10px] p-3.5 font-mono text-[11.5px] leading-relaxed text-zinc-300 whitespace-pre-wrap break-words">
                    {JSON.stringify(agg, null, 2)}
                  </pre>
                </div>
              </details>
            </div>
          </section>

          {/* 05 · Offline Verification */}
          <section className="mb-12 scroll-mt-20" id="verify">
            <div className="tf-panel p-5 sm:p-6">
              <div className="flex items-end justify-between gap-4 flex-wrap mb-4 pb-3.5 border-b border-white/[0.08]">
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-emerald-400 mb-1.5">
                    05 · Independent Verification
                  </div>
                  <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-zinc-100">
                    Reproduce the receipt offline
                  </h2>
                </div>
                <span className="badge badge-ok">Node 26.14.0 · Stellar JS SDK 17.5.0</span>
              </div>

              <div className="bg-[#060708] border border-white/[0.15] rounded-[14px] overflow-hidden mb-4">
                <div className="flex items-center justify-between gap-3 flex-wrap px-3.5 py-2.5 bg-[#12151a] border-b border-white/[0.08]">
                  <div className="flex gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
                    <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
                    <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
                  </div>
                  <span className="font-mono text-[11.5px] text-zinc-500">
                    candidate root · zero wallet · offline replay
                  </span>
                </div>
                <div className="px-4 py-4 font-mono text-[13.5px] text-emerald-400 break-all">
                  <span className="text-zinc-500 select-none mr-2">$</span>
                  (cd verify &amp;&amp; npm ci --ignore-scripts) &amp;&amp; node verify/validate.mjs
                </div>
              </div>

              <div className="grid md:grid-cols-3 gap-3 mb-4">
                <div className="tf-inset p-3.5">
                  <strong className="block text-[13px] font-semibold text-zinc-100 mb-1">
                    Dual Ed25519 Signatures
                  </strong>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Recomputes SHA-256 content digests, token ID bindings, and Soroban channel
                    voucher commitments.
                  </p>
                </div>
                <div className="tf-inset p-3.5">
                  <strong className="block text-[13px] font-semibold text-zinc-100 mb-1">
                    Archived RPC Envelopes
                  </strong>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Verifies open and close transaction hashes, source signers, and native contract
                    transfer events.
                  </p>
                </div>
                <div className="tf-inset p-3.5">
                  <strong className="block text-[13px] font-semibold text-zinc-100 mb-1">
                    Exact Stroop Conservation
                  </strong>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Confirms buyer refund, provider payout, zero residual escrow balance, and
                    separate network fees.
                  </p>
                </div>
              </div>

              <p className="text-xs text-zinc-500 leading-relaxed">
                Checks signed ACKs, voucher amounts, opening and closing transaction signatures,
                archived transfers and recorded balance arithmetic. Upload records and original
                WASM are withheld for build-path privacy. Of the story fees, {story.uploadFee} XLM
                is the reported upload fee. An archive alone cannot establish consensus.
              </p>
            </div>
          </section>

          <footer className="pt-5 border-t border-white/[0.08] flex justify-between items-center gap-3 flex-wrap font-mono text-xs text-zinc-500">
            <span>TokenFlow · Interruption-safe metered AI inference on Stellar Soroban</span>
            <div className="flex items-center gap-4">
              <Link href="/dashboard" className="text-emerald-400 hover:text-emerald-300">
                Interactive Dashboard →
              </Link>
              <a
                href="https://github.com/dadiengalfred/tokenflow"
                target="_blank"
                rel="noreferrer"
                className="text-zinc-400 hover:text-zinc-200"
              >
                GitHub Source ↗
              </a>
            </div>
          </footer>
        </main>
      </div>
    </>
  )
}
