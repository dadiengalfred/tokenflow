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

const STACK_LOGOS = [
  'Stellar',
  'Soroban',
  'Stellar MPP',
  'Qwen2.5',
  'Ed25519',
  'SQLite WAL',
  'Rust WASM',
  'Next.js',
] as const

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

function DiamondMark({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.9" />
      <path
        d="M12 4.5C13.6 8.8 15.2 10.4 19.5 12C15.2 13.6 13.6 15.2 12 19.5C10.4 15.2 8.8 13.6 4.5 12C8.8 10.4 10.4 8.8 12 4.5Z"
        fill="currentColor"
      />
    </svg>
  )
}

export default function LandingPage() {
  return (
    <>
      <Head>
        <title>TokenFlow · Pay for the Output, Not the Interruption</title>
        <meta
          name="description"
          content="Interruption-safe, usage-based AI inference payments on Stellar Soroban. Settle verified acknowledged batches and refund unused escrow automatically."
        />
      </Head>

      <div className="min-h-[100dvh] bg-[#050608] text-zinc-100 selection:bg-white/20 selection:text-white overflow-x-hidden">
        {/* Minimal Floating Header */}
        <header className="fixed top-0 inset-x-0 z-30 border-b border-white/[0.06] bg-[#050608]/70 backdrop-blur-xl">
          <div className="max-w-[1140px] mx-auto px-5 sm:px-6 h-14 flex items-center justify-between gap-4">
            <Link href="/" className="flex items-center gap-2.5 group">
              <span className="w-7 h-7 rounded-lg bg-white/[0.08] border border-white/[0.15] grid place-items-center text-white">
                <DiamondMark className="w-4 h-4" />
              </span>
              <span className="text-[14.5px] font-semibold tracking-tight text-white">
                TokenFlow
              </span>
              <span className="hidden sm:inline-block text-[10.5px] font-mono uppercase tracking-wider text-zinc-400 bg-white/[0.05] border border-white/[0.08] px-2 py-0.5 rounded-full">
                Stellar Testnet
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-1 text-[13px] text-zinc-400" aria-label="Primary">
              <a href="#intro" className="px-3 py-1.5 rounded-lg hover:text-white transition-colors">
                Problem &amp; Solution
              </a>
              <a href="#how" className="px-3 py-1.5 rounded-lg hover:text-white transition-colors">
                How it Works
              </a>
              <a href="#provide" className="px-3 py-1.5 rounded-lg hover:text-white transition-colors">
                What we Prove
              </a>
              <a href="#ack" className="px-3 py-1.5 rounded-lg hover:text-white transition-colors">
                ACK Ledger
              </a>
              <a href="#verify" className="px-3 py-1.5 rounded-lg hover:text-white transition-colors">
                Verify
              </a>
            </nav>

            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white text-[#050608] hover:bg-zinc-200 text-xs font-semibold tracking-tight transition-colors whitespace-nowrap"
            >
              Explore TokenFlow
            </Link>
          </div>
        </header>

        {/* HERO: Centered Sculptural 3D Waves + Vertical Light Beam */}
        <section className="relative pt-28 sm:pt-32 pb-16 sm:pb-24 overflow-hidden">
          {/* Full-bleed bespoke dark architectural waves backdrop */}
          <div className="pointer-events-none absolute inset-0">
            <img
              src="/images/hero-waves.jpg"
              alt=""
              className="w-full h-full object-cover object-bottom opacity-95"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#050608]/85 via-[#050608]/25 to-[#050608]" />
            <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#050608] to-transparent" />
          </div>

          <div className="relative z-10 max-w-[900px] mx-auto px-5 sm:px-6 text-center flex flex-col items-center">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.06] border border-white/[0.12] font-mono text-[10.5px] uppercase tracking-[0.16em] text-zinc-300 mb-6 backdrop-blur-md">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,.8)]" />
              Built on Stellar · Designed for the Agentic Economy
            </div>

            <h1 className="text-[42px] sm:text-[64px] font-semibold tracking-[-0.045em] leading-[1.03] text-white mb-5">
              Pay for the output.
              <span className="block bg-gradient-to-b from-white via-zinc-200 to-zinc-500 bg-clip-text text-transparent">
                Not the interruption.
              </span>
            </h1>

            <p className="text-[15.5px] sm:text-[17px] text-zinc-300/90 max-w-[54ch] leading-relaxed mb-7">
              Pay for the intelligence you receive, not the output you never get. Interruption-safe
              AI inference payments on Stellar — settle acknowledged batches and recover unused
              funds when a stream stops.
            </p>

            {/* Pure White Primary Pill CTA (exact reference match) */}
            <div className="flex flex-wrap items-center justify-center gap-3 mb-14">
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white text-[#050608] hover:bg-zinc-200 text-[13.5px] font-semibold tracking-tight shadow-[0_0_32px_rgba(255,255,255,0.22)] transition-all"
              >
                Explore TokenFlow
              </Link>
              <a
                href="#ack"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/[0.06] border border-white/[0.14] text-zinc-200 hover:bg-white/[0.12] hover:text-white text-[13.5px] font-medium backdrop-blur-md transition-colors"
              >
                View Testnet Proof ↓
              </a>
            </div>

            {/* Centered Luminous Dark Glass Emblem sitting inside the vertical beam */}
            <div className="relative flex flex-col items-center mb-16 sm:mb-20">
              <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-2xl bg-[#111318]/90 border border-white/25 grid place-items-center text-white shadow-[0_0_50px_rgba(255,255,255,0.22),inset_0_1px_0_rgba(255,255,255,0.35)] backdrop-blur-md">
                <DiamondMark className="w-8 h-8" />
              </div>
              <div className="mt-4 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0a0c10]/85 border border-white/[0.1] font-mono text-[11px] text-zinc-300 backdrop-blur-md tf-num">
                <span className="text-emerald-400">0.050 XLM settled</span>
                <span className="text-zinc-600">·</span>
                <span>0.950 XLM refunded</span>
                <span className="text-zinc-600">·</span>
                <span>50/68 tokens paid</span>
              </div>
            </div>

            {/* Monochrome Stack / Ecosystem Strip */}
            <div className="w-full pt-4 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-zinc-400/80 text-[13px] font-medium tracking-tight">
              {STACK_LOGOS.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-zinc-200 transition-colors"
                >
                  <span className="w-1 h-1 rounded-full bg-zinc-600" />
                  {item}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* BAND 1: INTRODUCTION — What is TokenFlow? (Problem & Solution) */}
        <section id="intro" className="max-w-[1060px] mx-auto px-5 sm:px-6 py-20 scroll-mt-20">
          <div className="text-center max-w-[680px] mx-auto mb-12">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.1] font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400 mb-4">
              <DiamondMark className="w-3 h-3 text-zinc-300" />
              Introduction
            </div>
            <h2 className="text-3xl sm:text-[42px] font-semibold tracking-[-0.035em] text-white leading-tight mb-4">
              What is TokenFlow?
            </h2>
            <p className="text-[14.5px] sm:text-[15.5px] text-zinc-400 leading-relaxed">
              AI streams can fail, connections can drop, and requests can be interrupted.
              Interrupted AI streams leave buyers paying for unacknowledged output and providers
              exposed to unpaid work. TokenFlow settles AI inference payments on Stellar in
              verified, acknowledged batches — refunding unused funds automatically.
            </p>
          </div>

          {/* 3 Horizontal Dark Glass Feature Pills (exact reference match) */}
          <div className="grid md:grid-cols-3 gap-4">
            {[
              {
                title: 'Problem: Unbounded Risk',
                sub: 'Advance max authorization leaves buyers overpaying on disconnects; postpay leaves providers exposed.',
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M12 9v4m0 4h.01M10.3 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ),
              },
              {
                title: 'Solution: Batch ACKs',
                sub: 'Authorize payments incrementally every ≤ 25 verified tokens using dual Ed25519 commitments.',
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ),
              },
              {
                title: 'Automatic Soroban Refund',
                sub: 'Close the channel at the highest valid voucher — provider gets paid, buyer recovers unused XLM.',
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M4 7v10c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V7M4 7c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5M4 7c0-2 3.6-3.5 8-3.5s8 1.5 8 3.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ),
              },
            ].map((card) => (
              <div
                key={card.title}
                className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] hover:border-white/[0.16] p-5 flex items-start gap-4 transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
              >
                <div className="w-11 h-11 rounded-xl bg-[#13151b] border border-white/[0.1] grid place-items-center text-zinc-200 flex-none">
                  {card.icon}
                </div>
                <div>
                  <h3 className="text-[14.5px] font-semibold text-white mb-1">{card.title}</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">{card.sub}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* BAND 2: HOW IT WORKS — 4 Tall Dark Sculptural Cards */}
        <section id="how" className="max-w-[1140px] mx-auto px-5 sm:px-6 py-20 scroll-mt-20">
          <div className="text-center max-w-[660px] mx-auto mb-12">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.1] font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400 mb-4">
              <DiamondMark className="w-3 h-3 text-zinc-300" />
              Escrow · Verify · Sign · Settle
            </div>
            <h2 className="text-3xl sm:text-[42px] font-semibold tracking-[-0.035em] text-white leading-tight mb-3">
              How it Works
            </h2>
            <p className="text-[14.5px] text-zinc-400 leading-relaxed">
              Intelligent payments that stop when inference stops. Instead of authorizing the
              maximum cost upfront, buyers sign incremental commitments as batches arrive.
            </p>
          </div>

          {/* 4-Column Tall Reference Cards */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: Open Escrow (Radial Glow Emblem — matches "Choose Node") */}
            <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] p-5 flex flex-col justify-between min-h-[340px] overflow-hidden relative shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="text-center">
                <h3 className="text-[16px] font-semibold text-white mb-2">Open Escrow</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Deposit 1.000 test XLM once into a Soroban one-way channel with a hard spend cap.
                </p>
              </div>
              <div className="relative h-44 flex items-center justify-center mt-4">
                <div className="w-36 h-36 rounded-full bg-radial bg-[radial-gradient(circle,rgba(255,255,255,0.16)_0%,rgba(255,255,255,0.04)_45%,transparent_72%)] flex items-center justify-center">
                  <div className="w-12 h-12 rounded-2xl bg-[#14171e] border border-white/25 grid place-items-center text-white shadow-[0_0_28px_rgba(255,255,255,0.2)]">
                    <DiamondMark className="w-6 h-6" />
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Stream Batches (Layered List — matches "Deploy to CORA") */}
            <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] p-5 flex flex-col justify-between min-h-[340px] overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="text-center">
                <h3 className="text-[16px] font-semibold text-white mb-2">Stream Batches</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Qwen2.5 delivers ≤ 25 tokens per batch with canonical IDs and SHA-256 digests.
                </p>
              </div>
              <div className="mt-5 space-y-1.5 font-mono text-[11px]">
                <div className="px-3 py-2 rounded-lg bg-white/[0.02] border border-white/[0.05] text-zinc-500 flex justify-between">
                  <span>Batch 01 · 25 tok</span>
                  <span>0.025 XLM</span>
                </div>
                <div className="px-3 py-2.5 rounded-lg bg-white/[0.09] border border-white/[0.2] text-white flex justify-between shadow-[0_8px_20px_rgba(0,0,0,0.45)]">
                  <span className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    Batch 02 · 25 tok
                  </span>
                  <span className="text-emerald-300">0.050 XLM</span>
                </div>
                <div className="px-3 py-2 rounded-lg bg-white/[0.02] border border-white/[0.05] text-amber-400/80 flex justify-between">
                  <span>Batch 03 · 18 tok</span>
                  <span>Halted</span>
                </div>
                <div className="px-3 py-2 rounded-lg bg-white/[0.015] border border-white/[0.04] text-zinc-600 flex justify-between">
                  <span>Close · Ledger</span>
                  <span>6,506,652</span>
                </div>
              </div>
            </div>

            {/* Card 3: Sign Voucher (Isometric 3D Cube — matches "Register + Publish") */}
            <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] p-5 flex flex-col justify-between min-h-[340px] overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="text-center">
                <h3 className="text-[16px] font-semibold text-white mb-2">Sign Commitment</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Client verifies output locally and signs a cumulative Ed25519 voucher off-chain.
                </p>
              </div>
              <div className="mt-3 flex flex-col items-center">
                <img
                  src="/images/iso-cube.jpg"
                  alt="Modular cryptographic commitment blocks"
                  className="w-36 h-36 object-contain mix-blend-lighten opacity-95"
                />
                <div className="w-full mt-2 px-3 py-1.5 rounded-full bg-[#13161d] border border-white/[0.12] flex items-center justify-between text-[11px] font-mono text-zinc-300">
                  <span>Voucher: 0.050 XLM</span>
                  <span className="w-5 h-5 rounded-full bg-white/15 grid place-items-center text-white text-[10px]">
                    ↑
                  </span>
                </div>
              </div>
            </div>

            {/* Card 4: Settle & Refund (Code Terminal — matches "Playground Mode") */}
            <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] p-5 flex flex-col justify-between min-h-[340px] overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="text-center">
                <h3 className="text-[16px] font-semibold text-white mb-2">Settle &amp; Refund</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  On interrupt, Soroban pays the highest valid ACK and refunds the unused deposit.
                </p>
              </div>
              <div className="mt-5 rounded-xl bg-[#060709] border border-white/[0.1] overflow-hidden">
                <div className="px-3 py-2 border-b border-white/[0.07] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-white/20" />
                  <span className="w-2 h-2 rounded-full bg-white/20" />
                  <span className="w-2 h-2 rounded-full bg-white/20" />
                </div>
                <pre className="p-3 font-mono text-[10.5px] leading-5 text-zinc-400 overflow-hidden">
{`{
  "generated": 68,
  "acknowledged": 50,
  "payout": "0.050 XLM",
  "refund": "0.950 XLM",
  "balance": "0"
}`}
                </pre>
              </div>
            </div>
          </div>
        </section>

        {/* BAND 3: WHAT WE PROVE — 3-Col + 2-Col Bento Showcase (exact reference match!) */}
        <section id="provide" className="max-w-[1140px] mx-auto px-5 sm:px-6 py-20 scroll-mt-20">
          <div className="text-center max-w-[660px] mx-auto mb-12">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.1] font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400 mb-4">
              <DiamondMark className="w-3 h-3 text-zinc-300" />
              Verified on Stellar Testnet · Protocol {story.protocolVersion}
            </div>
            <h2 className="text-3xl sm:text-[42px] font-semibold tracking-[-0.035em] text-white leading-tight mb-3">
              What we prove
            </h2>
            <p className="text-[14.5px] text-zinc-400 leading-relaxed">
              Every claim is backed by real Stellar Testnet transactions, signed Ed25519 batch
              proofs, and an independent offline verifier.
            </p>
          </div>

          {/* Top 3-Column Bento Row */}
          <div className="grid md:grid-cols-3 gap-4 mb-4">
            {/* Bento 1: Hardware Tile Grid + 68/50 Proof */}
            <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] overflow-hidden flex flex-col justify-between shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="relative h-48 overflow-hidden bg-[#060709]">
                <img
                  src="/images/bento-grid.jpg"
                  alt="TokenFlow Soroban channel kernel"
                  className="w-full h-full object-cover opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0b0c10] via-transparent to-transparent" />
              </div>
              <div className="p-5 pt-2">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <h3 className="text-[16px] font-semibold text-white">68 Generated · 50 Paid</h3>
                  <span className="font-mono text-[11px] text-emerald-400 tf-num">0.050 XLM</span>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed mb-3">
                  Real Qwen2.5-0.5B inference interrupted before Batch 3. Provider received 0.050
                  XLM and buyer recovered 0.950 XLM on ledger {closeTx.ledger.toLocaleString()}.
                </p>
                <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden flex">
                  <div className="h-full bg-emerald-400" style={{ width: `${paidPct}%` }} />
                  <div className="h-full bg-white/20 flex-1" />
                </div>
              </div>
            </div>

            {/* Bento 2: Stacked Live ACK Ledger Preview */}
            <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] overflow-hidden flex flex-col justify-between shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="h-48 p-5 flex flex-col justify-center gap-2 bg-gradient-to-b from-white/[0.03] to-transparent">
                <div className="px-3 py-2 rounded-lg bg-white/[0.03] border border-white/[0.06] font-mono text-[11px] text-zinc-500 flex justify-between">
                  <span>Batch 01 · 25 tokens</span>
                  <span>0.025 XLM ✓</span>
                </div>
                <div className="px-3.5 py-2.5 rounded-lg bg-white/[0.09] border border-white/[0.2] font-mono text-[11.5px] text-white flex justify-between shadow-lg">
                  <span>Batch 02 · 25 tokens</span>
                  <span className="text-emerald-300">0.050 XLM ✓</span>
                </div>
                <div className="px-3 py-2 rounded-lg bg-amber-500/[0.07] border border-amber-500/25 font-mono text-[11px] text-amber-300 flex justify-between">
                  <span>Batch 03 · 18 tokens</span>
                  <span>Interrupted ⊘</span>
                </div>
              </div>
              <div className="p-5 pt-2">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <h3 className="text-[16px] font-semibold text-white">Dual-Signed ACKs</h3>
                  <Link
                    href="/dashboard?run=story"
                    className="font-mono text-[11px] text-emerald-400 hover:text-emerald-300"
                  >
                    Replay →
                  </Link>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Every batch binds exact token IDs, UTF-8 text SHA-256 digest, and cumulative
                  Soroban voucher stroops with durable SQLite WAL replay protection.
                </p>
              </div>
            </div>

            {/* Bento 3: Offline Watcher Recovery */}
            <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] overflow-hidden flex flex-col justify-between shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="h-48 p-5 flex flex-col justify-center bg-gradient-to-b from-white/[0.03] to-transparent">
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/[0.07]">
                    <div className="text-[11px] text-white tf-num">6,506,634</div>
                    <div className="text-[10px] text-zinc-500 mt-0.5">Close initiated</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                    <div className="text-[11px] text-emerald-300 tf-num">6,506,635</div>
                    <div className="text-[10px] text-emerald-400/80 mt-0.5">Watcher 0.075 XLM</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/[0.07]">
                    <div className="text-[11px] text-zinc-300 tf-num">6,506,650</div>
                    <div className="text-[10px] text-zinc-500 mt-0.5">Waiting deadline</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                    <div className="text-[11px] text-emerald-300 tf-num">6,506,652</div>
                    <div className="text-[10px] text-emerald-400/80 mt-0.5">Refund 0.925 XLM</div>
                  </div>
                </div>
              </div>
              <div className="p-5 pt-2">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <h3 className="text-[16px] font-semibold text-white">Offline Watcher</h3>
                  <Link
                    href="/dashboard?run=watch"
                    className="font-mono text-[11px] text-emerald-400 hover:text-emerald-300"
                  >
                    Replay →
                  </Link>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Even when the gateway goes dark, an independent watcher settles the highest valid
                  voucher 15 ledgers before deadline while the buyer recovers 0.925 XLM.
                </p>
              </div>
            </div>
          </div>

          {/* Bottom 2 Wide Bento Cards (exact match to reference bottom row!) */}
          <div className="grid lg:grid-cols-2 gap-4">
            {/* Left Wide Card: Sculptural Metallic Ribbon + Exposure Comparison */}
            <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] overflow-hidden flex flex-col justify-between shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="relative h-52 overflow-hidden bg-[#060709]">
                <img
                  src="/images/bento-ribbon.jpg"
                  alt="Bounded authorization comparison"
                  className="w-full h-full object-cover opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0b0c10] via-[#0b0c10]/30 to-transparent" />
              </div>
              <div className="p-6 pt-2">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3 className="text-lg font-semibold text-white">Zero Excess Authorization</h3>
                  <span className="font-mono text-[11px] text-zinc-400">48 local observations</span>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed mb-4">
                  Under an advance maximum fallback, a mid-stream disconnect leaves 1.000 XLM
                  authorized. TokenFlow authorized only 0.050 XLM — keeping 95% of the deposit
                  unsigned.
                </p>
                <div className="space-y-2.5 font-mono text-[11px] tf-num">
                  <div>
                    <div className="flex justify-between text-zinc-400 mb-1">
                      <span>Advance max fallback</span>
                      <span className="text-amber-300">1.000 XLM (100%)</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                      <div className="h-full w-full bg-amber-400/80" />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-zinc-200 mb-1">
                      <span>TokenFlow batch billing</span>
                      <span className="text-emerald-300">0.050 XLM (5.0%)</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                      <div className="h-full bg-emerald-400" style={{ width: '5%' }} />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Wide Card: Dark Code Terminal — Independent Offline Verifier */}
            <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] overflow-hidden flex flex-col justify-between shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="p-5 pb-0">
                <div className="rounded-xl bg-[#060709] border border-white/[0.1] overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-white/[0.07] flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
                      <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
                      <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
                    </div>
                    <span className="font-mono text-[10.5px] text-zinc-500">
                      Node 26.14.0 · Stellar JS SDK 17.5.0
                    </span>
                  </div>
                  <pre className="p-4 font-mono text-[11.5px] leading-6 text-zinc-300 overflow-x-auto">
<span className="text-zinc-500">$</span> <span className="text-emerald-300">(cd verify &amp;&amp; npm ci --ignore-scripts) &amp;&amp; node verify/validate.mjs</span>
{'\n'}<span className="text-emerald-400">PASS</span> watch 3 ACKs; stroops 750000 / 9250000
{'\n'}<span className="text-emerald-400">PASS</span> story 2 ACKs; stroops 500000 / 9500000
{'\n'}<span className="text-emerald-400">PASS</span> cut   1 ACK;  stroops 250000 / 9750000
                  </pre>
                </div>
              </div>
              <div className="p-6">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3 className="text-lg font-semibold text-white">Independent Offline Verifier</h3>
                  <a
                    href="#verify"
                    className="font-mono text-[11px] text-emerald-400 hover:text-emerald-300"
                  >
                    Full scope ↓
                  </a>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Recomputes SHA-256 content digests, Ed25519 binding &amp; Soroban voucher
                  signatures, archived RPC envelopes, and exact stroop transfer conservation — with
                  zero wallet or private keys.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* BAND 4: FULL CRYPTOGRAPHIC PROOF EXPLORER (#ack, #onchain, #watch, #verify) */}
        <section id="ack" className="max-w-[1140px] mx-auto px-5 sm:px-6 py-16 border-t border-white/[0.06] scroll-mt-20">
          <div className="flex items-end justify-between gap-4 flex-wrap mb-8">
            <div>
              <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-zinc-400 mb-2">
                Recorded Session · Run {story.id.slice(0, 8)}
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-white">
                Cryptographic ACK Ledger &amp; On-Chain Receipts
              </h2>
            </div>
            <Link
              href="/dashboard?run=story"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.12] text-xs font-medium text-white hover:bg-white/[0.12] transition-colors"
            >
              Replay this session live →
            </Link>
          </div>

          {/* Batch Cards */}
          <div className="space-y-3 mb-12">
            {story.batches.map((b) => {
              const prevS = Number(b.previous)
              const amtS = Number(b.amount)
              const deltaS = b.paid ? amtS - prevS : 0
              return (
                <article
                  key={b.index}
                  className={
                    'rounded-2xl border p-5 ' +
                    (b.paid
                      ? 'bg-[#0b0c10] border-white/[0.08]'
                      : 'bg-amber-500/[0.03] border-amber-500/25')
                  }
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono text-xs font-semibold uppercase tracking-wider text-white">
                        Batch {String(b.index).padStart(2, '0')} · {b.units} tokens
                      </span>
                      <span className={`badge ${b.paid ? 'badge-ok' : 'badge-warn'}`}>
                        {b.paid ? 'Signed & ACKed' : 'Interrupted · No Signature'}
                      </span>
                    </div>
                    <div className="font-mono text-sm font-semibold tf-num">
                      <span className={b.paid ? 'text-emerald-400' : 'text-amber-400'}>
                        {b.paid
                          ? `${xlmFromStroops(amtS)} XLM cumulative (+${xlmFromStroops(deltaS)})`
                          : '0.000 XLM delta · Halted'}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#060709] border border-white/[0.06] px-4 py-3 font-mono text-[13.5px] leading-7 text-zinc-200 whitespace-pre-wrap break-words mb-3">
                    {b.text}
                  </div>

                  <details className="pt-1">
                    <summary className="cursor-pointer list-none flex items-center justify-between font-mono text-xs text-zinc-400 hover:text-white select-none py-1">
                      <span>
                        digest {shortHex(b.digest, 12, 8)} ·{' '}
                        {b.paid
                          ? 'Inspect signed ACK, Qwen2.5 token IDs & raw proof'
                          : 'Inspect unaccepted offer & token IDs'}
                      </span>
                      <span className="text-zinc-500">+</span>
                    </summary>
                    <div className="mt-3 space-y-3">
                      <div className="grid sm:grid-cols-2 gap-2 font-mono text-xs">
                        <div className="p-3 rounded-lg bg-[#060709] border border-white/[0.06] break-all">
                          <div className="text-[10px] uppercase text-zinc-500 mb-1">SHA-256 Digest</div>
                          <div className="text-zinc-200">{b.digest}</div>
                        </div>
                        <div className="p-3 rounded-lg bg-[#060709] border border-white/[0.06] break-all">
                          <div className="text-[10px] uppercase text-zinc-500 mb-1">
                            {b.paid ? 'Ed25519 Voucher Signature' : 'Settlement Impact'}
                          </div>
                          <div className="text-zinc-200">
                            {b.paid && b.signature
                              ? shortHex(b.signature, 20, 14)
                              : '0 stroops added · excluded from final close'}
                          </div>
                        </div>
                      </div>
                      <pre className="p-3.5 rounded-xl bg-[#060709] border border-white/[0.06] font-mono text-[11px] text-zinc-400 whitespace-pre-wrap break-words max-h-[300px] overflow-y-auto">
                        {JSON.stringify(b.raw, null, 2)}
                      </pre>
                    </div>
                  </details>
                </article>
              )
            })}
          </div>

          {/* On-Chain Records Grid */}
          <div className="grid lg:grid-cols-2 gap-4 mb-10">
            <div id="onchain" className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] p-5 scroll-mt-20">
              <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/[0.07]">
                <span className="font-mono text-xs uppercase tracking-wider text-zinc-300 font-semibold">
                  Qwen2.5 Session Contract
                </span>
                <span className="badge badge-ok">0.050 Paid / 0.950 Refunded</span>
              </div>
              <code className="block font-mono text-xs text-zinc-300 bg-[#060709] border border-white/[0.06] rounded-lg px-3 py-2 break-all mb-3">
                {story.channel}
              </code>
              <div className="space-y-2">
                {story.transactions.map((t, i) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-xl bg-[#060709] border border-white/[0.06]"
                  >
                    <div className="flex justify-between gap-2 flex-wrap text-xs mb-1">
                      <span className="font-medium text-white">{storyMeta[i][0]}</span>
                      <span className="font-mono text-zinc-500 tf-num">
                        Ledger {t.ledger.toLocaleString()} · {xlmFromStroops(t.fee, 7)} XLM
                      </span>
                    </div>
                    <a
                      href={`https://stellar.expert/explorer/testnet/tx/${t.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-[11.5px] text-emerald-400 hover:underline break-all"
                    >
                      {t.id} ↗
                    </a>
                  </div>
                ))}
              </div>
            </div>

            <div id="watch" className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] p-5 scroll-mt-20">
              <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/[0.07]">
                <span className="font-mono text-xs uppercase tracking-wider text-zinc-300 font-semibold">
                  Offline Watcher Fixture Contract
                </span>
                <span className="badge">0.075 Settled / 0.925 Refunded</span>
              </div>
              <code className="block font-mono text-xs text-zinc-300 bg-[#060709] border border-white/[0.06] rounded-lg px-3 py-2 break-all mb-3">
                {watch.channel}
              </code>
              <div className="space-y-2">
                {watch.transactions.slice(2).map((t, i) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-xl bg-[#060709] border border-white/[0.06]"
                  >
                    <div className="flex justify-between gap-2 flex-wrap text-xs mb-1">
                      <span className="font-medium text-white">{watchMeta[i][0]}</span>
                      <span className="font-mono text-zinc-500">{watchMeta[i][1]}</span>
                    </div>
                    <a
                      href={`https://stellar.expert/explorer/testnet/tx/${t.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-[11.5px] text-emerald-400 hover:underline break-all"
                    >
                      {t.id} ↗
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Policy Table & Offline Scope */}
          <div id="verify" className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] p-5 sm:p-6 scroll-mt-20">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
              <h3 className="text-base font-semibold text-white">
                Local Policy Harness (48 Observations) &amp; Verification Scope
              </h3>
              <span className="font-mono text-[11px] text-zinc-400">
                Total story fees: {story.fees} test XLM (separate from cap)
              </span>
            </div>

            <div className="overflow-x-auto border border-white/[0.07] rounded-xl mb-4">
              <table className="w-full border-collapse text-xs tf-num">
                <thead>
                  <tr className="bg-[#060709] border-b border-white/[0.07] font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                    <th className="text-left px-3 py-2.5">Scenario / Policy</th>
                    <th className="text-right px-3 py-2.5">Runs</th>
                    <th className="text-right px-3 py-2.5">Excess Auth</th>
                    <th className="text-right px-3 py-2.5">Unpaid Tokens</th>
                    <th className="text-right px-3 py-2.5">Median Local</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(agg).map(([key, vals]) => {
                    const exInt = Number(vals.excess)
                    return (
                      <tr key={key} className="border-b border-white/[0.05] last:border-none">
                        <td className="px-3 py-2 font-mono text-zinc-200">{key}</td>
                        <td className="px-3 py-2 text-right font-mono text-zinc-400">{vals.n}</td>
                        <td
                          className={
                            'px-3 py-2 text-right font-mono ' +
                            (exInt > 0 ? 'text-amber-400' : 'text-emerald-400')
                          }
                        >
                          {exInt.toLocaleString()} ({xlmFromStroops(exInt)} XLM)
                        </td>
                        <td
                          className={
                            'px-3 py-2 text-right font-mono ' +
                            (vals.unpaid > 0 ? 'text-amber-400' : 'text-zinc-400')
                          }
                        >
                          {vals.unpaid}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-zinc-400">
                          {vals.medianMs.toFixed(2)} ms
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-zinc-500 leading-relaxed">
              Independent verifier checks signed ACKs, voucher amounts, opening and closing
              transaction signatures, archived transfers, and recorded balance arithmetic. Upload
              records and original WASM are withheld for build-path privacy. Of the story fees,{' '}
              {story.uploadFee} XLM is the reported upload fee. An archive alone cannot establish
              consensus.
            </p>
          </div>
        </section>

        {/* Minimal Footer */}
        <footer className="border-t border-white/[0.06] py-8 px-5 sm:px-6">
          <div className="max-w-[1140px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-mono text-zinc-500">
            <div className="flex items-center gap-2 text-zinc-300">
              <DiamondMark className="w-4 h-4" />
              <span>TokenFlow · Interruption-safe AI payments on Stellar Soroban</span>
            </div>
            <div className="flex items-center gap-5">
              <Link href="/dashboard" className="text-white hover:text-emerald-300 transition-colors">
                Explore Dashboard →
              </Link>
              <a
                href="https://github.com/dadiengalfred/tokenflow"
                target="_blank"
                rel="noreferrer"
                className="hover:text-zinc-200 transition-colors"
              >
                GitHub ↗
              </a>
            </div>
          </div>
        </footer>
      </div>
    </>
  )
}
