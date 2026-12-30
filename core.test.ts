import { test, expect } from 'vitest'
import { meter, client } from './meter.ts'
import { listen, deliver } from './api.ts'
import { StrKey, Keypair } from '@stellar/stellar-sdk'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
function setup(limit = 1000, count = 3) {
  const k = Keypair.random(),
    dir = mkdtempSync(tmpdir() + '/tf-')
  const t = {
    session: randomUUID(),
    request: randomUUID(),
    channel: StrKey.encodeContract(Buffer.alloc(32, 1)),
    recipient: 'recipient',
    token: 'XLM',
    signer: k.publicKey(),
    limit,
    count,
  }
  const m = meter(dir + '/gateway.sqlite', t),
    c = client(dir + '/client.sqlite', t, k)
  return { k, dir, t, m, c }
}
test('normal completion and highest accepted', () => {
  const { m, c } = setup()
  for (let i = 1; i <= 3; i++) m.ack(c.sign(m.offer(i)))
  expect(m.status().state).toBe('COMPLETE')
  expect(m.latest()?.amount).toBe(750000n)
  expect(() => m.offer(4)).toThrow()
})
test('one outstanding batch and immutable retry', () => {
  const { m } = setup()
  const b = m.offer(1)
  expect(() => m.offer(2)).toThrow()
  expect(m.offer(1)).toEqual(b)
})
test('tampered content, price, metadata and signatures', () => {
  const { m, c } = setup()
  const b = m.offer(1)
  for (const change of [
    { text: b.text + 'x' },
    { amount: '1' },
    { digest: 'x' },
    { units: 20 },
    { terms: { ...b.terms, recipient: 'attacker' } },
  ])
    expect(() => c.sign({ ...b, ...change })).toThrow()
  const a = c.sign(b)
  expect(() => m.ack({ ...a, binding: '00'.repeat(64) })).toThrow()
  expect(() => m.ack({ ...a, authorization: 'invalid' })).toThrow()
  expect(m.status().total).toBe('0')
})
test('cross-channel and stale replay, duplicate returns original after later ACK', () => {
  const { t, m, c, dir } = setup()
  const other = meter(dir + '/other', {
    ...t,
    channel: StrKey.encodeContract(Buffer.alloc(32, 2)),
  })
  other.offer(1)
  const a = c.sign(m.offer(1))
  expect(() => other.ack(a)).toThrow()
  const r = m.ack(a),
    b = m.offer(2)
  expect(() => m.ack({ ...a, index: 2 })).toThrow()
  m.ack(c.sign(b))
  expect(m.ack(a)).toEqual(r)
  expect(m.status().total).toBe('500000')
})
test('exhaust cap with bounded final fragment', () => {
  const { m, c } = setup(31)
  m.ack(c.sign(m.offer(1)))
  const b = m.offer(2)
  expect(b.units).toBe(6)
  m.ack(c.sign(b))
  expect(m.status().state).toBe('CAP')
  expect(m.latest()?.amount).toBe(310000n)
  expect(() => m.offer(3)).toThrow()
})
test('concurrent HTTP acknowledgments commit once', async () => {
  const { m, c, t } = setup(),
    api = await listen(m, t)
  try {
    const a = c.sign(m.offer(1))
    const [x, y] = await Promise.all([
      api.call('ack', 1, a),
      api.call('ack', 1, a),
    ])
    expect([x.status, y.status]).toEqual([200, 200])
    expect(await x.json()).toEqual(await y.json())
    expect(m.status()).toMatchObject({ revision: 2, i: 1, total: '250000' })
  } finally {
    await api.close()
  }
})
test('disconnect during response freezes without an ACK', async () => {
  const { m, t } = setup(),
    api = await listen(m, t)
  try {
    const stream = await api.call('batch', 1)
    const reader = stream.body!.getReader()
    await reader.read()
    await reader.cancel()
    await sleep(160)
    expect(m.status().state).toBe('DISCONNECTED')
    expect(m.latest()).toBeUndefined()
    expect(() => m.offer(1)).toThrow()
  } finally {
    await api.close()
  }
})
test('signed but unaccepted batch cannot settle', () => {
  const { m, c } = setup()
  m.ack(c.sign(m.offer(1)))
  const pending = c.sign(m.offer(2))
  m.stop('DISCONNECTED')
  expect(() => m.ack(pending)).toThrow()
  expect(m.latest()?.amount).toBe(250000n)
})
test('on-chain close signal freezes issuance', async () => {
  const { m, t, k, dir } = setup()
  let i = 0
  expect((await deliver(dir, t, k, 0, async () => ++i <= 2))?.amount).toBe(
    250000n,
  )
  expect(m.status().state).toBe('CLOSING')
})
test('kill points before ACK and after commit across three Node processes', () => {
  const id = randomUUID(),
    cwd = mkdtempSync(tmpdir() + '/tf-recovery-')
  for (const [step, status] of [
    ['before', 73],
    ['after', 74],
    ['recover', 0],
  ] as const) {
    const r = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./crash.ts', import.meta.url)), id, step],
      { cwd, encoding: 'utf8' },
    )
    expect(r.status, r.stderr).toBe(status)
  }
}, 90000)
test('UTF-8 response split within a multibyte scalar preserves exact bytes', async () => {
  const { m, t, c } = setup(1000, 10),
    api = await listen(m, t)
  try {
    for (let i = 1; i <= 9; i++) {
      const b = await (await api.call('batch', i)).json()
      expect(b).toEqual(m.offer(i))
      m.ack(c.sign(b))
    }
    expect(m.status().total).toBe('2250000')
  } finally {
    await api.close()
  }
})
test('no challenge before delivery, restart rejects altered quote and unexplained totals', () => {
  const { m, c, dir, t } = setup()
  expect(() => m.challenge(1)).toThrow()
  expect(() => meter(dir + '/gateway.sqlite', { ...t, limit: 1 })).toThrow()
  expect(() => c.pending({ i: 1, total: '250000' })).toThrow()
})
import { model, tokenizer, sha } from './model.ts'
test('variable EOF and forged ID replay', () => {
  const { dir, t, k } = setup()
  const terms = {
    ...t,
    inference: { model, tokenizer, promptHash: sha('test'), price: '10000' },
  }
  const m = meter(dir + '/model', terms),
    c = client(dir + '/modelclient', terms, k)
  const b = m.offer(1, { text: 'hi', ids: [1, 2], eof: true })
  expect(() => c.sign({ ...b, units: 3 })).toThrow()
  const bad = c.sign({ ...b, output: { text:'hi',eof:true, ids: [3, 4] } })
  expect(() => m.ack(bad)).toThrow()
  const other = client(dir + '/honest', terms, k)
  m.ack(other.sign(b))
  expect(m.status()).toMatchObject({ state: 'COMPLETE', total: '20000' })
})
test('exclusive owner and key recovery after missing journal row', async () => {
  const { vault } = await import('./vault.ts')
  const { DatabaseSync } = await import('node:sqlite')
  const v = vault()
  expect(() => vault(v.id)).toThrow()
  const id = randomUUID()
  const fs = await import('node:fs')
  const dest = '.private/' + id
  fs.mkdirSync(dest, { mode: 0o700 })
  fs.mkdirSync(dest+'/buyer',{mode:0o700});fs.copyFileSync(v.dir+'/buyer/buyer.key',dest+'/buyer/buyer.key')
  expect(vault(id).buyer.publicKey()).toBe(v.buyer.publicKey())
})
test('expired missing transaction cannot be replaced or resubmitted',async()=>{
 const {vi}=await import('vitest')
 const {server}=await import('./check.ts')
 const {submit}=await import('./journal.ts')
 const {vault}=await import('./vault.ts')
 const {Networks,Account,Operation,TransactionBuilder}=await import('@stellar/stellar-sdk')
 const v=vault()
 const tx=new TransactionBuilder(new Account(v.buyer.publicKey(),'0'),{fee:'100',networkPassphrase:Networks.TESTNET}).addOperation(Operation.manageData({name:'test',value:'expiry'})).setTimebounds(0,10).build()
 v.put('close',tx.toXDR())
 const lookup=vi.spyOn(server,'getTransaction').mockResolvedValue({status:'NOT_FOUND'} as any)
 const send=vi.spyOn(server,'sendTransaction')
 const prepare=vi.fn()
 try{
 await expect(submit(v,'close',prepare)).rejects.toThrow('UNKNOWN')
 await expect(submit(v,'close_start',prepare)).rejects.toThrow()
 expect(send).not.toHaveBeenCalled()
 expect(prepare).not.toHaveBeenCalled()
 }finally{lookup.mockRestore();send.mockRestore()}
})

test('short first batch reaches the entire cap without losing final tokens', () => {
  const { dir, t, k } = setup()
  const terms = { ...t, count: 41, inference: { model, tokenizer, promptHash: sha('test'), price: '10000' } }
  const m = meter(dir + '/short-first', terms)
  const c = client(dir + '/short-client', terms, k)
  let remaining = t.limit
  for (let i = 1; remaining; i++) {
    const units = Math.min(i === 1 ? 6 : 25, remaining)
    const batch = m.offer(i, { text: 'a'.repeat(units), ids: Array(units).fill(64), eof: false })
    m.ack(c.sign(batch))
    remaining -= units
  }
  expect(m.status()).toMatchObject({ state: 'CAP', i: 41, total: '10000000' })
})
