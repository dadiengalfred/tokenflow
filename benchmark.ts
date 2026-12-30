// Local policy experiment only. Never produces a voucher usable on an actual session.
import { Keypair, StrKey } from '@stellar/stellar-sdk'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { client, fixture, meter } from './meter.ts'
import { commitment, deposit } from './rail.ts'
import assert from 'node:assert/strict'
for (const scenario of ['complete', 'interrupt', 'unacked', 'retry']) {
  for (const policy of ['advance', 'batch']) {
    const dir = mkdtempSync(tmpdir() + '/tf-local-')
    const key = Keypair.random()
    const t = {
      session: randomUUID(),
      request: 'comparison',
      channel: StrKey.encodeContract(randomBytes(32)),
      signer: key.publicKey(),
      token: 'fixture-XLM',
      recipient: 'fixture',
      count: 40,
      limit: 1000,
    }
    const g = meter(dir + '/g', t),
      c = client(dir + '/c', t, key)
    const start = performance.now()
    let first = 0,
      delivered = 0,
      acked = 0,
      acks = 0,
      authorized = 0n
    function authorize(n: bigint) {
      const msg = commitment(t.channel, n)
      assert(key.verify(msg, key.sign(msg)))
      authorized = n
    }
    if (policy === 'advance') authorize(deposit)
    for (let i = 1; i <= 40; i++) {
      if (i === 13 && scenario === 'interrupt') break
      const b = policy === 'batch' ? g.offer(i) : undefined
      const text = b?.text ?? fixture(i, 25)
      if (i === 1) first = performance.now() - start
      delivered += Array.from(text).length
      if (i === 13 && scenario === 'unacked') break
      if (b) {
        const a = c.sign(b)
        const r = g.ack(a)
        acks++
        if (scenario === 'retry' && i === 5) {
          assert.deepEqual(g.ack(a), r)
          acks++
        }
        authorized = BigInt(r.amount)
      }
      acked += 25
    }
    if (policy === 'advance' && acked === 1000)
      authorize(BigInt(acked) * 10000n)
    if (policy === 'batch') {
      g.stop()
      assert.equal(g.latest()!.amount, authorized)
    }
    console.log(
      JSON.stringify({
        policy,
        scenario,
        generated: delivered,
        delivered,
        acknowledged: acked,
        authorized: String(authorized),
        excess: String(authorized - BigInt(acked) * 10000n),
        unpaidUnits: Math.max(0, delivered - Number(authorized / 10000n)),
        ackCalls: acks,
        firstMs: first,
        totalMs: performance.now() - start,
      }),
    )
    g.close()
    c.close()
  }
}
