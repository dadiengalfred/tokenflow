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

import { vi, describe, afterEach } from 'vitest'
import { generate } from './model.ts'
describe('local Qwen characters split across tokens', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  const party = [...Buffer.from('🎉')]
  const split = [[...Buffer.from(' '), party[0], party[1]], [party[2]], [party[3]]]
  const word = (s: string) => [...Buffer.from(s)]
  // Token ID i + 1 decodes to script[i]. The prompt is the single token 999.
  function llama(script: number[][], eos = true) {
    const real = globalThis.fetch
    const decode = (ids: number[]) =>
      Buffer.from(ids.flatMap((id) => script[id - 1])).toString()
    vi.stubGlobal('fetch', async (url: string, init: any) => {
      if (!String(url).startsWith('http://127.0.0.1:8091/')) return real(url, init)
      const body = JSON.parse(init.body)
      if (url.endsWith('/tokenize')) return Response.json({ tokens: [999] })
      if (url.endsWith('/detokenize'))
        return Response.json({ content: decode(body.tokens) })
      expect(body).toMatchObject({ stream: false, return_tokens: true })
      const start = body.prompt.length - 1
      const ids = script.map((_, i) => i + 1).slice(start, start + body.n_predict)
      const end = eos && ids.length < body.n_predict
      return Response.json({
        content: decode(ids),
        tokens: end ? [...ids, 151645] : ids,
        tokens_predicted: ids.length + Number(end),
        stop_type: end ? 'eos' : 'limit',
      })
    })
  }
  const run = (prior: number[], max: number) =>
    generate('party', prior, max, new AbortController().signal)

  test('emoji inside a batch keeps every token ID and one piece per token', async () => {
    llama([word('Yay'), ...split, word('!')])
    expect(await run([], 25)).toEqual({
      ids: [1, 2, 3, 4, 5],
      text: 'Yay 🎉!',
      eof: true,
      pieces: ['Yay', '', '', ' 🎉', '!'],
    })
  })
  test('emoji cut by the batch limit is left for the next batch', async () => {
    llama([word('Yay'), ...split, word('!')])
    const first = await run([], 3)
    expect(first).toEqual({ ids: [1], text: 'Yay', eof: false, pieces: ['Yay'] })
    expect(await run(first.ids, 25)).toMatchObject({ ids: [2, 3, 4, 5], text: ' 🎉!' })
  })
  test('no room for a whole character yields no billable output', async () => {
    llama(split)
    expect(await run([], 2)).toEqual({ ids: [], text: '', eof: false, pieces: [] })
  })
  test('invalid bytes and short responses are still rejected', async () => {
    llama([[0xff], ...Array(5).fill(word('a'))])
    await expect(run([], 6)).rejects.toThrow('invalid model text')
    llama([word('a')], false)
    await expect(run([], 6)).rejects.toThrow('incomplete response')
  })
  test('delivery bills each emoji token once across the 6-token boundary', async () => {
    vi.stubEnv('TF_LOCAL', '1')
    // Five words, then an emoji whose first token is the sixth of batch one.
    const script = [...Array(5).fill(word('a')), ...split, word('!')]
    llama(script)
    const { t, k } = setup(40)
    const terms = {
      ...t,
      count: 41,
      inference: { model, tokenizer, promptHash: sha('party'), price: '10000' },
    }
    const fresh = mkdtempSync(tmpdir() + '/tf-emoji-')
    const best = await deliver(fresh, terms, k, 0, async () => true, 'party')
    const m = meter(fresh + '/gateway.sqlite', terms)
    expect(m.history().map((b) => [b.text, b.units])).toEqual([
      ['aaaaa', 5],
      [' 🎉!', 4],
    ])
    expect(best?.amount).toBe(90000n)
    expect(m.status().state).toBe('COMPLETE')
    m.close()
  })
})

import { stoppedReplay } from './web/lib/replay.ts'
test('a replay stopped early keeps its counters and shows no receipt', () => {
  const playing = {
    id: 'run',
    status: 'Receiving',
    running: true,
    n: 5,
    units: 0,
    ack: '0.000',
    receipt: { payout: '0.050' } as object | null,
  }
  expect(stoppedReplay(playing)).toEqual({
    ...playing,
    running: false,
    cancel: true,
    settling: false,
    status: 'Stopped',
    receipt: null,
  })
  expect(playing.receipt).toEqual({ payout: '0.050' })
})
