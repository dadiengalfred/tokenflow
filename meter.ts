import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { Keypair } from '@stellar/stellar-sdk'
import { Challenge, Credential } from 'mppx'
import { channel as method } from '@stellar/mpp/channel'
import { buildCommitmentMessage } from './vendor/dist/channel/commitment.js'
import { quote, deposit } from './rail.ts'

import { type Output, model, tokenizer, outputUnits, reconstructCloud } from './model.ts'
export type Terms = {
  inference?: {
    model: string
    tokenizer: string
    promptHash: string
    price: string
  }
  session: string
  request: string
  channel: string
  recipient: string
  token: string
  signer: string
  limit: number
  count: number
}
export type Batch = {
  output?: Output
  terms: Terms
  index: number
  text: string
  digest: string
  previous: string
  amount: string
  units: number
  challenge: string
}
export type Ack = { index: number; binding: string; authorization: string }
type Receipt = { index: number; digest: string; amount: string }
const json = JSON.stringify
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const version = 'TokenFlow/3:stellar:testnet:25:10000'
const bytes = (t: Terms, amount: string) =>
  buildCommitmentMessage({
    channel: t.channel,
    amount: BigInt(amount),
    network: 'stellar:testnet',
  })
// Deterministic output, never run for a future batch.
export function fixture(index: number, n: number) {
  const alphabet = Array.from('A quiet river flows beneath the stars. 🌊 ')
  return Array.from(
    { length: n },
    (_, i) => alphabet[((index - 1) * 25 + i) % alphabet.length],
  ).join('')
}
function expected(t: Terms, index: number, previous: string) {
  assert(Number.isSafeInteger(index) && index > 0 && index <= t.count)
  const units = Math.min(25, t.limit - (index - 1) * 25)
  assert(units > 0 && BigInt(previous) === BigInt(index - 1) * 250000n)
  const amount = String(quote(BigInt(previous), BigInt(units)))
  return { units, amount }
}
function binding(b: Batch) {
  return Buffer.from(
    json([
      version,
      b.terms,
      b.index,
      b.digest,
      b.output ? [sha(json(b.output.cloud ?? b.output.ids)), b.output.eof] : 'fixture-unicode-v1',
      b.units,
      b.previous,
      b.amount,
      b.challenge,
    ]),
  )
}
function validate(t: Terms, b: Batch) {
  assert.deepEqual(t, b.terms)
  if (t.inference) {
    const o = b.output
    const isLocalModel =
      t.inference.model === model && t.inference.tokenizer === tokenizer
    const isCloudModel =
      /^cloud:(openai|nvidia):logprobs-v1:[^:]+:[0-9a-f]{64}$/.test(t.inference.tokenizer) &&
      t.inference.model === sha(t.inference.tokenizer)
    assert(
      (isLocalModel || isCloudModel) && t.inference.price === '10000',
    )
    assert(
      o &&
        outputUnits(o) === b.units &&
        b.units > 0 &&
        b.units <= 25 &&
        typeof o.eof === 'boolean',
    )
    if (isCloudModel) {
      reconstructCloud(o, BigInt(b.previous))
      if (o.cloud?.emptyStop) {
        assert(t.inference.tokenizer.startsWith('cloud:nvidia:logprobs-v1:'))
        assert(o.cloud.completionTokens! <= t.limit)
      }
      if (BigInt(b.amount) === BigInt(t.limit) * 10000n) assert(o.eof)
    } else {
      assert(!o.cloud && Array.isArray(o.ids))
      assert(o.ids.every((x) => Number.isSafeInteger(x) && x >= 0 && x < 151643))
    }
    assert(
      b.text === o.text &&
        b.text.isWellFormed() &&
        b.text.length &&
        sha(b.text) === b.digest,
    )
    assert(
      String(quote(BigInt(b.previous), BigInt(b.units))) === b.amount &&
        BigInt(b.amount) <= BigInt(t.limit) * 10000n,
    )
  } else {
    assert(!b.output)
    const { units, amount } = expected(t, b.index, b.previous)
    assert(
      b.amount === amount &&
        b.units === units &&
        b.text.isWellFormed() &&
        Array.from(b.text).length === units,
    )
    assert(sha(b.text) === b.digest && b.text === fixture(b.index, units))
  }
  const c = Challenge.deserialize(b.challenge)
  assert(
    c.method === 'stellar' &&
      c.intent === 'channel' &&
      c.realm === 'tokenflow.local',
  )
  assert.deepEqual(c.request, request(t, b))
}
function request(t: Terms, b: Omit<Batch, 'challenge'>) {
  return {
    amount: String(BigInt(b.amount) - BigInt(b.previous)),
    channel: t.channel,
    externalId: t.request,
    methodDetails: {
      network: 'stellar:testnet',
      reference: b.digest,
      cumulativeAmount: b.previous,
    },
  }
}
export function verify(t: Terms, b: Batch, a: Ack) {
  validate(t, b)
  const k = Keypair.fromPublicKey(t.signer)
  assert(
    a.index === b.index &&
      /^[0-9a-f]{128}$/.test(a.binding) &&
      k.verify(binding(b), Buffer.from(a.binding, 'hex')),
  )
  const c = Credential.deserialize(a.authorization)
  assert.deepEqual(c.challenge, Challenge.deserialize(b.challenge))
  const payload = method.schema.credential.payload.parse(c.payload)
  assert(payload.action === 'voucher' && payload.amount === b.amount)
  const signature = Buffer.from(payload.signature, 'hex')
  assert(k.verify(bytes(t, b.amount), signature))
  return { amount: BigInt(b.amount), signature }
}
function open(path: string, t: Terms) {
  assert(
    Number.isSafeInteger(t.limit) &&
      t.limit > 0 &&
      BigInt(t.limit) * 10000n <= deposit,
  )
  assert(Number.isSafeInteger(t.count) && t.count > 0 && t.count <= (t.inference ? 41 : 40))
  const db = new DatabaseSync(path)
  db.exec(
    'PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA fullfsync=ON;PRAGMA busy_timeout=5000;CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY CHECK(id=1),terms TEXT NOT NULL)',
  )
  const terms = json([version, t])
  db.prepare('INSERT OR IGNORE INTO config VALUES(1,?)').run(terms)
  assert(db.prepare('SELECT terms FROM config').get()?.terms === terms)
  return db
}
function atomic<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export function client(path: string, t: Terms, key: Keypair) {
  assert(key.publicKey() === t.signer)
  const db = open(path, t)
  db.exec(
    'CREATE TABLE IF NOT EXISTS signed(i INTEGER PRIMARY KEY,b TEXT,a TEXT)',
  )
  const last = () =>
    db.prepare('SELECT * FROM signed ORDER BY i DESC LIMIT 1').get()
  function sign(b: Batch): Ack {
    return atomic(db, () => {
      validate(t, b)
      const row = last()
      if (row?.i === b.index) {
        assert(row.b === json(b))
        return JSON.parse(String(row.a))
      }
      assert(
        b.index === Number(row?.i ?? 0) + 1 &&
          b.previous === (row ? JSON.parse(String(row.b)).amount : '0'),
      )
      const payload = {
        action: 'voucher',
        amount: b.amount,
        signature: Buffer.from(key.sign(bytes(t, b.amount))).toString('hex'),
      }
      const a = {
        index: b.index,
        binding: Buffer.from(key.sign(binding(b))).toString('hex'),
        authorization: Credential.serialize(
          Credential.from({
            challenge: Challenge.deserialize(b.challenge),
            payload,
          }),
        ),
      }
      db.prepare('INSERT INTO signed VALUES(?,?,?)').run(
        b.index,
        json(b),
        json(a),
      )
      return a
    })
  }
  return {
    sign,
    close: () => db.close(),
    pending: (status: { i: number; total: string }) => {
      const row = last()
      if (!row) {
        assert(status.i === 0 && status.total === '0')
        return
      }
      const b: Batch = JSON.parse(String(row.b)),
        a: Ack = JSON.parse(String(row.a))
      verify(t, b, a)
      if (status.i === b.index && status.total === b.amount) return
      assert(status.i === b.index - 1 && status.total === b.previous)
      return a
    },
  }
}
export function meter(path: string, t: Terms) {
  const db = open(path, t)
  db.exec(`CREATE TABLE IF NOT EXISTS session(id INTEGER PRIMARY KEY CHECK(id=1),i INTEGER,total TEXT,state TEXT,revision INTEGER);
 INSERT OR IGNORE INTO session VALUES(1,0,'0','ACTIVE',0);
 CREATE TABLE IF NOT EXISTS batches(i INTEGER PRIMARY KEY,b TEXT NOT NULL,a TEXT,receipt TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS outstanding ON batches((1)) WHERE a IS NULL;`)
  function status() {
    return db.prepare('SELECT i,total,state,revision FROM session').get() as {
      i: number
      total: string
      state: string
      revision: number
    }
  }
  function transition(
    s: ReturnType<typeof status>,
    state: string,
    i = s.i,
    total = s.total,
  ) {
    assert(
      db
        .prepare(
          'UPDATE session SET state=?,i=?,total=?,revision=revision+1 WHERE revision=? AND total=? AND state=?',
        )
        .run(state, i, total, s.revision, s.total, s.state).changes === 1,
    )
  }
  function offer(index: number, output?: Output): Batch {
    return atomic(db, () => {
      const s = status()
      assert(s.state === 'ACTIVE' && index === s.i + 1)
      const row = db.prepare('SELECT b FROM batches WHERE i=?').get(index)
      if (row) return JSON.parse(String(row.b))
      assert(Boolean(output) === Boolean(t.inference))
      const price = output
        ? {
            units: outputUnits(output),
            amount: String(quote(BigInt(s.total), BigInt(outputUnits(output)))),
          }
        : expected(t, index, s.total)
      const text = output?.text ?? fixture(index, price.units)
      const b = {
        terms: t,
        output,
        index,
        text,
        digest: sha(text),
        previous: s.total,
        ...price,
      }
      const challenge = Challenge.serialize(
        Challenge.fromMethod(method, {
          id: randomUUID(),
          realm: 'tokenflow.local',
          request: request(t, b),
        }),
      )
      const out = { ...b, challenge }
      validate(t, out)
      db.prepare('INSERT INTO batches(i,b) VALUES(?,?)').run(index, json(out))
      transition(s, 'ACTIVE')
      return out
    })
  }
  function ack(a: Ack): Receipt {
    return atomic(db, () => {
      const row = db.prepare('SELECT * FROM batches WHERE i=?').get(a.index)
      assert(row)
      if (row.a) {
        assert(row.a === json(a))
        return JSON.parse(String(row.receipt))
      }
      const s = status(),
        b: Batch = JSON.parse(String(row.b))
      assert(
        s.state === 'ACTIVE' && s.i + 1 === a.index && s.total === b.previous,
      )
      verify(t, b, a)
      const receipt = { index: b.index, digest: b.digest, amount: b.amount }
      assert(
        db
          .prepare('UPDATE batches SET a=?,receipt=? WHERE i=? AND a IS NULL')
          .run(json(a), json(receipt), a.index).changes === 1,
      )
      transition(
        s,
        BigInt(b.amount) === BigInt(t.limit) * 10000n
          ? 'CAP'
          : b.output?.eof || b.index === t.count
            ? 'COMPLETE'
            : 'ACTIVE',
        b.index,
        b.amount,
      )
      return receipt
    })
  }
  function stop(reason = 'STOPPED') {
    return atomic(db, () => {
      const s = status()
      if (s.state === 'ACTIVE') transition(s, reason)
      return status()
    })
  }
  function latest() {
    return atomic(db, () => {
      const s = status()
      assert(s.state !== 'ACTIVE')
      const rows = db
        .prepare('SELECT * FROM batches WHERE a IS NOT NULL ORDER BY i')
        .all()
      assert(rows.length === s.i)
      let result
      let prev = 0n
      for (const [i, row] of rows.entries()) {
        assert(row.i === i + 1)
        const b = JSON.parse(String(row.b))
        assert(b.index === row.i && b.previous === String(prev))
        result = verify(t, b, JSON.parse(String(row.a)))
        prev = result.amount
      }
      assert((result?.amount ?? 0n) === BigInt(s.total))
      return result
    })
  }
  function challenge(i: number) {
    const s = status()
    assert(s.state === 'ACTIVE' && i === s.i + 1)
    const row = db
      .prepare('SELECT b FROM batches WHERE i=? AND a IS NULL')
      .get(i)
    assert(row)
    return (JSON.parse(String(row.b)) as Batch).challenge
  }
  return {
    history: () =>
      db
        .prepare('SELECT b FROM batches ORDER BY i')
        .all()
        .map((x) => JSON.parse(String(x.b)) as Batch),
    status,
    offer,
    ack,
    stop,
    latest,
    challenge,
    close: () => db.close(),
  }
}
