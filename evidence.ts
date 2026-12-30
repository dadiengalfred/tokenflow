import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { Credential, Challenge } from 'mppx'
import { verify, type Batch, type Ack } from './meter.ts'
import { server } from './check.ts'
import { transfers } from './verify.ts'
import { deposit } from './rail.ts'
import {
  hash,
  Networks,
  Asset,
  StrKey,
  scValToNative,
} from '@stellar/stellar-sdk'
import assert from 'node:assert/strict'

const encode = (v: unknown) =>
  JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? String(x) : x), 2)
const live = process.argv.includes('--rpc')
import { reconstruct, reconstructCloud } from './model.ts'
const manifest = []
for (const file of readdirSync('evidence').filter((n) =>
  /^[a-f0-9-]{36}\.json$/.test(n),
)) {
  const r = JSON.parse(readFileSync('evidence/' + file, 'utf8'))
  assert.equal(r.network.passphrase, Networks.TESTNET)
  assert.equal(r.terms.token, Asset.native().contractId(Networks.TESTNET))
  assert.equal(
    r.wasm,
    Buffer.from(hash(readFileSync('channel.wasm'))).toString('hex'),
  )
  assert.equal(r.terms.session + '.json', file)
  const path = 'evidence/' + r.terms.session + '.proof.json'
  if (process.argv.includes('--export') && !existsSync(path)) {
    assert(r.final.balance === '0' && r.final.closeEffectiveAtLedger)
    const db = new DatabaseSync(
      '.private/' + r.terms.session + '/gateway.sqlite',
      { readOnly: true },
    )
    const records = db
      .prepare('SELECT b,a FROM batches ORDER BY i')
      .all()
      .map((row) => {
        const batch = JSON.parse(String(row.b))
        if (!row.a) return { batch }
        const a: Ack = JSON.parse(String(row.a))
        const { payload } = Credential.deserialize(a.authorization)
        return { batch, binding: a.binding, payload }
      })
    db.close()
    writeFileSync(path, encode(records) + '\n')
  }
  const rows = JSON.parse(readFileSync(path, 'utf8'))
  let total = 0n,
    index = 0,
    highest = ''
  for (const row of rows) {
    const b: Batch = row.batch
    assert.equal(b.index, index + 1)
    assert.equal(b.previous, String(total))
    if (b.output && process.argv.includes('--tokens')) {
      if (b.output.cloud) reconstructCloud(b.output,total)
      else await reconstruct(b.output.ids, b.text)
    }
    if (!row.binding) {
      assert(row === rows.at(-1))
      break
    }
    const a = {
      index: b.index,
      binding: row.binding,
      authorization: Credential.serialize(
        Credential.from({
          challenge: Challenge.deserialize(b.challenge),
          payload: row.payload,
        }),
      ),
    }
    const verified = verify(r.terms, b, a)
    total = verified.amount
    highest = verified.signature.toString('hex')
    index++
  }
  assert.equal(r.signature ?? '', highest)
  assert.equal(total, BigInt(r.amount))
  const tx = r.transactions
  assert.equal(r.final.from, r.from)
  assert.equal(r.final.to, r.terms.recipient)
  assert.equal(r.final.token, r.terms.token)
  assert(
    r.final.closeEffectiveAtLedger > 0 &&
      r.final.closeEffectiveAtLedger <= r.final.currentLedger,
  )
  assert.equal(
    tx
      .slice(2)
      .reduce((f: bigint, x: { fee: string }) => f + BigInt(x.fee), 0n),
    BigInt(r.buyerFees) + BigInt(r.merchantFees),
  )
  const receiptEvents = []
  for (const [i, x] of tx.entries()) {
    if (live) {
      const got = await server.getTransaction(x.id)
      assert.equal(got.status, 'SUCCESS')
      assert.equal(got.ledger, x.ledger)
      assert.equal(String(got.resultXdr.feeCharged), x.fee)
      if (i === 1) {
        const opening = got.events.contractEventsXdr
          .flat()
          .find(
            (e) =>
              e.contractId &&
              StrKey.encodeContract(e.contractId.toBytes()) ===
                r.terms.channel &&
              scValToNative(e.body.v0.topics[0]) === 'open',
          )
        assert(opening)
        const data = scValToNative(opening.body.v0.data)
        assert.equal(
          StrKey.encodeEd25519PublicKey(data.commitment_key),
          r.terms.signer,
        )
        assert.equal(data.from, r.from)
        assert.equal(data.to, r.terms.recipient)
        assert.equal(data.token, r.terms.token)
        assert.equal(data.amount, deposit)
      }
      if (i) receiptEvents.push(...(await transfers(x.id)))
    }
  }
  if (live) assert.equal(encode(receiptEvents), encode(r.events))
  assert.equal(
    BigInt(r.before.buyer) - BigInt(r.funded.buyer),
    deposit + BigInt(tx[0].fee) + BigInt(tx[1].fee),
  )
  assert.equal(r.funded.merchant, r.before.merchant)
  assert.equal(
    BigInt(r.after.merchant) -
      BigInt(r.funded.merchant) +
      BigInt(r.merchantFees),
    total,
  )
  assert.equal(
    BigInt(r.after.buyer) - BigInt(r.funded.buyer) + BigInt(r.buyerFees),
    deposit - total,
  )
  assert.equal(r.payout, String(total))
  assert.equal(r.refund, String(deposit - total))
  assert.equal(r.final.balance, '0')
  assert.equal(r.final.withdrawn, r.amount)
  assert.deepEqual(r.events, [
    [r.from, r.terms.channel, String(deposit)],
    ...(total ? [[r.terms.channel, r.terms.recipient, r.amount]] : []),
    ...(BigInt(r.refund)>0n ? [[r.terms.channel, r.from, r.refund]] : []),
  ])
  manifest.push({
    file,
    mode: r.mode,
    channel: r.terms.channel,
    accepted: index,
    generated: rows.length,
    payout: r.payout,
    refund: r.refund,
    transactions: tx,
  })
  console.log('verified', file, r.mode, index, total)
}
assert(manifest.length > 0)
if (process.argv.includes('--export'))
  writeFileSync(
    'evidence/manifest.json',
    encode({ network: 'stellar:testnet', unit: 'stroop', runs: manifest }) +
      '\n',
  )
