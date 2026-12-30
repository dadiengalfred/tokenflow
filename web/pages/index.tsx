import { useState, useEffect } from 'react'
export default function Home() {
  const [s, set] = useState<any>({}),
    [error, err] = useState(''),
    [prompt, P] = useState(
      'Write a short story about a lighthouse that dreams of sailing. Use four vivid sentences.',
    ),
    [mode, M] = useState('qwen'),
    [budget, B] = useState('1.000')
  async function call(action?: string) {
    try {
      const r = await fetch('/api/session', {
        method: action ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', 'x-tokenflow': 'local' },
        body: action
          ? JSON.stringify({ action, prompt, mode, budget })
          : undefined,
      })
      if (r.status === 429 && !action) return
      if (!r.ok)
        throw Error(
          r.status===503?'Local model unavailable. Start llama-server or select the fixture.':r.status === 400
            ? 'Use a short prompt and a cap from 0.001 to 1.000 XLM.'
            : 'Session unavailable. Check the current run before retrying.',
        )
      const next = await r.json()
      if(action||next.running)err('')
      set(next)
    } catch (e: any) {
      err(e.message)
    }
  }
  useEffect(() => {
    call()
    const t = setInterval(() => call(), 350)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (s.id) {
      P(s.prompt)
      M(s.mode)
      B(s.budget)
    }
  }, [s.id])
  const locked = s.running || (s.id && !s.receipt)
  return (
    <main className="max-w-6xl mx-auto px-6">
      <header className="flex items-center justify-between py-6 border-b border-stone-300">
        <strong className="text-2xl tracking-tight">
          <b>↗</b> TokenFlow
        </strong>
        <span className="badge">● STELLAR TESTNET</span>
      </header>
      <h1 className="text-4xl tracking-tight mt-9 mb-2 font-medium">
        Stop the story. Settle the last ACK.
      </h1>
      <p className="text-stone-600 mb-7">
        The local buyer checks batches of up to 25 before signing. Only acknowledged batches
        count toward payment.
      </p>
      <section className="grid md:grid-cols-[350px_1fr] gap-5">
        <article>
          <h2>Session setup</h2>{s.id&&<small>Run {s.id.slice(0,8)} · {s.budget} XLM cap · 1 XLM deposit</small>}
          <fieldset disabled={!!locked}>
            <label>
              Source
              <select value={mode} onChange={(e) => M(e.target.value)}>
                <option value="qwen">Qwen 2.5 · 0.5B / Local CPU</option>
                <option value="normal">Fixture · deterministic demo</option>
              </select>
            </label>
            <label>
              Prompt
              <textarea
                disabled={mode === 'normal'}
                rows={4}
                maxLength={512}
                value={mode === 'normal' ? 'Fixed Unicode fixture' : prompt}
                onChange={(e) => P(e.target.value)}
              />
            </label>
            <label>
              Spend cap · test XLM
              <input value={budget} onChange={(e) => B(e.target.value)} />
            </label>
          </fieldset>
          <p className="text-sm my-4 text-stone-600">
            Deposit 1 test XLM. Automatically sign verified batches at 0.001 XLM
            per {mode === 'qwen' ? 'output token' : 'fixture unit'}. Fees are
            separate.
          </p>
          <button
            className={s.running?'stop':''} disabled={!s.status || (s.running&&(s.cancel||s.settling))}
            onClick={() =>
              call(s.running ? 'stop' : locked ? 'resume' : 'start')
            }
          >
            {s.running
              ? s.settling?'Checking settlement…':s.cancel
                ? 'Stopping…'
                : 'Cancel output & settle'
              : locked
                ? 'Reconcile original run'
                : 'Fund & start  ↗'}
          </button>
          {error && (
            <p role="alert" className="mt-4 text-red-800">
              {error}
            </p>
          )}
        </article>
        <article className="flex flex-col">
          <div className="flex justify-between items-center">
            <h2>{s.mode === 'normal' ? 'Fixture output' : 'Model response'}</h2>
            <span role="status" className="badge">{s.status || 'Connecting'}</span>
          </div>
          <div className="flex-1 py-6 leading-7 whitespace-pre-wrap break-words min-h-44">
            {s.text || (
              <span className="text-stone-500">
                {s.running
                  ? 'Waiting for the first batch…'
                  : 'Output will appear here.'}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 border-t pt-5 gap-3">
            {[
              [s.mode==='normal'?'Fixture units':'Generated tokens',s.generated||0],
              ['Received', s.n || 0],
              ['Acknowledged',s.units||0],
              ['Unacknowledged',Math.max(0,(s.n||0)-(s.units||0))],
              ['Signed · XLM', s.signed || '0.000'],
              ['Accepted · XLM', s.ack || '0.000'],
            ].map(([l, v]) => (
              <div key={l}>
                <small>{l}</small>
                <div className="text-2xl tabular-nums">{v}</div>
              </div>
            ))}
          </div>
          {s.receipt ? (
            <div className="receipt">
              <strong>Verified settlement · test XLM</strong>
              <p>
                Paid {s.receipt.payout} · Refunded {s.receipt.refund} · Fees{' '}
                {s.receipt.fees}
              </p>
              {s.receipt.tx.map((x: any) => (
                <a
                  className="underline mr-4"
                  key={x.id}
                  href={'https://stellar.expert/explorer/testnet/tx/' + x.id}
                  target="_blank"
                  rel="noreferrer"
                >
                  Ledger {x.ledger} ↗
                </a>
              ))}
            </div>
          ) : (
            <p className="receipt">
              {s.status === 'Unknown'
                ? 'Confirmation missing. Reconcile the original transaction.'
                : 'Waiting for confirmed transfers.'}
            </p>
          )}
        </article>
      </section>
      <article className="my-5">
        <h2>Interruption after 25 tokens</h2>
        <p className="text-sm my-2">
          Recorded testnet run · 1 XLM maximum · authorization held when the
          next batch stops
        </p>
        <div className="grid md:grid-cols-2 gap-6 mt-4">
          <div>
            Advance policy harness · 1.000 XLM
            <div className="h-2 rounded bg-stone-400 mt-2" />
          </div>
          <div>
            <a
              className="underline"
              href="https://stellar.expert/explorer/testnet/tx/6ea0e0ade9af5b4bb61c06d1c49d73ca6cc418d0542f4b87f63ced84d08ccccb"
            >
              TokenFlow · 0.025 XLM ↗
            </a>
            <div className="h-2 rounded bg-stone-200 mt-2">
              <div className="bg-teal-700 h-2 rounded w-[2.5%]" />
            </div>
          </div>
        </div>
      </article>
    </main>
  )
}
