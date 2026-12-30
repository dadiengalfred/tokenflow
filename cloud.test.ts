import { test, expect, vi, afterEach } from 'vitest'
import { randomUUID, randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Keypair, StrKey } from '@stellar/stellar-sdk'
import {
  openProviderSSE,
  outputUnits,
  sha,
  type CloudProviderConfig,
} from './model.ts'
import { client, meter, verify } from './meter.ts'
import { deliver } from './api.ts'
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
const signal = () => new AbortController().signal
const token = (s: string | number[]) => ({
  token: typeof s === 'string' ? s : '<bytes>',
  bytes: typeof s === 'string' ? [...Buffer.from(s)] : s,
  logprob: -0.1,
})
const frame = (content: string, parts: (string | number[])[]) => ({
  choices: [
    {
      index: 0,
      delta: { content },
      logprobs: { content: parts.map(token) },
      finish_reason: null,
    },
  ],
})
const end = { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }
const usage = (n: number) => ({
  choices: [],
  usage: { prompt_tokens: 91, completion_tokens: n, total_tokens: 91 + n },
})
function config(id: 'openai' | 'nvidia'): CloudProviderConfig {
  const modelName =
    id === 'openai' ? 'gpt-4.1-mini' : 'nvidia/nemotron-3-ultra-550b-a55b'
  return {
    id,
    modelName,
    baseUrl: 'https://stub.invalid/v1',
    apiKey: 'test-only',
    label: id,
    descriptor: 'unused',
    modelHash: 'unused',
  }
}
function simulate(
  cfg: CloudProviderConfig,
  events: object[],
  chunk = 8192,
  done = true,
) {
  const model =
    cfg.id === 'openai' ? cfg.modelName + '-2025-04-14' : cfg.modelName
  const data = Buffer.from(
    events
      .map(
        (x) =>
          'data: ' +
          JSON.stringify({ id: 'chat-test', model, ...x }) +
          '\r\n\r\n',
      )
      .join('') + (done ? 'data: [DONE]\n\n' : ''),
  )
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    expect(body).toMatchObject({
      stream: true,
      model: cfg.modelName,
      logprobs: true,
      stream_options: { include_usage: true },
    })
    if (cfg.id === 'nvidia')
      expect(body.chat_template_kwargs.enable_thinking).toBe(false)
    return new Response(
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < data.length; i += chunk)
            controller.enqueue(data.subarray(i, i + chunk))
          controller.close()
        },
      }),
    )
  })
  vi.stubGlobal('fetch', request)
  return request
}
function setup(
  provider: Pick<CloudProviderConfig, 'descriptor' | 'modelHash'>,
  limit = 100,
) {
  const dir = mkdtempSync(tmpdir() + '/tf-cloud-'),
    key = Keypair.random()
  const terms = {
    session: randomUUID(),
    request: randomUUID(),
    channel: StrKey.encodeContract(randomBytes(32)),
    recipient: 'local',
    token: 'XLM',
    signer: key.publicKey(),
    limit,
    count: 41,
    inference: {
      model: provider.modelHash,
      tokenizer: provider.descriptor,
      promptHash: sha('test'),
      price: '10000',
    },
  }
  return { dir, key, terms }
}
for (const id of ['openai', 'nvidia'] as const) {
  const cfg = config(id)
  test(
    id + ' counts provider records independently of wire and SSE splits',
    async () => {
      for (const f of [
        [frame('unbelievable!', ['un', 'bel', 'ievable', '!'])],
        [
          frame('un', []),
          frame('believ', ['un', 'bel']),
          frame('able!', ['ievable', '!']),
        ],
      ]) {
        simulate(cfg, [...f, end, usage(4)], f.length === 1 ? 8192 : 1)
        const s = await openProviderSSE(cfg, 'test', 4)
        const out = await s.nextBatch(4, signal())
        expect(out.ids).toBeUndefined()
        expect(out.text).toBe('unbelievable!')
        expect(outputUnits(out)).toBe(4)
        expect(out.cloud?.completionTokens).toBe(4)
        const { dir, key, terms } = setup(s.provider, 4)
        const m = meter(dir + '/g', terms),
          c = client(dir + '/c', terms, key)
        const b = m.offer(1, out),
          ack = c.sign(b)
        expect(b.amount).toBe('40000')
        expect(m.ack(ack)).toEqual(m.ack(ack))
        expect(m.latest()?.amount).toBe(40000n)
        const altered = structuredClone(b)
        altered.output!.cloud!.bytes = ['u', 'nbel', 'ievable', '!'].map(
          (s) => [...Buffer.from(s)],
        )
        altered.output!.pieces = ['u', 'nbel', 'ievable', '!']
        expect(() => verify(terms, altered, ack)).toThrow()
        expect(() => verify(terms, { ...b, units: 1 }, ack)).toThrow()
        m.close()
        c.close()
        s.close()
      }
    },
  )
  test(
    id + ' splits an emoji across records without corrupting batches',
    async () => {
      simulate(
        cfg,
        [frame('a🌊b', ['a', [240, 159], [140, 138], 'b']), end, usage(4)],
        2,
      )
      const s = await openProviderSSE(cfg, 'test', 4)
      const first = await s.nextBatch(2, signal()),
        last = await s.nextBatch(3, signal())
      expect([first.text, outputUnits(first), first.eof]).toEqual([
        'a',
        1,
        false,
      ])
      expect([
        last.text,
        outputUnits(last),
        last.cloud?.offset,
        last.eof,
      ]).toEqual(['🌊b', 3, 1, true])
      s.close()
    },
  )
  for (const [name, frames] of Object.entries({
    missing: [frame('word', []), end, usage(1)],
    mismatch: [frame('x', ['y']), end, usage(1)],
    overBudget: [frame('xy', ['x', 'y']), end, usage(2)],
    malformedBytes: [frame('x', [[256]]), end, usage(1)],
    badUsage: [frame('x', ['x']), end, usage(2)],
    hidden: [
      frame('x', ['x']),
      end,
      {
        choices: [],
        usage: {
          completion_tokens: 1,
          completion_tokens_details: { reasoning_tokens: 1 },
        },
      },
    ],
    noUsage: [frame('x', ['x']), end],
    noFinish: [frame('x', ['x']), usage(1)],
    truncated: [frame('x', ['x']), end, usage(1)],
    wrongModel: [{ ...frame('x', ['x']), model: 'different' }, end, usage(1)],
    mixedStream: [frame('x', ['x']), { ...end, id: 'other' }, usage(1)],
  })) {
    test(id + ' rejects ' + name, async () => {
      simulate(cfg, frames, 20, name !== 'truncated')
      await expect(
        (async () => {
          const s = await openProviderSSE(cfg, 'test', 1)
          return s.nextBatch(1, signal())
        })(),
      ).rejects.toThrow()
    })
  }
  test(id + ' stops on cancellation before billing', async () => {
    simulate(cfg, [frame('x', ['x']), end, usage(1)])
    const s = await openProviderSSE(cfg, 'test', 1)
    await expect(s.nextBatch(1, AbortSignal.abort())).rejects.toThrow()
    await expect(s.nextBatch(1, signal())).rejects.toThrow()
  })
}
test('isolated verification and restart settle only the signed prefix', async () => {
  const cfg = config('nvidia')
  const request = simulate(cfg, [
    frame('abcdefg', [...'abcdefg']),
    end,
    usage(99),
  ])
  const stream = await openProviderSSE(cfg, 'test', 20)
  expect(request).toHaveBeenCalledTimes(1)
  vi.unstubAllGlobals()
  vi.stubEnv('TF_LOCAL', '1')
  const { dir, key, terms } = setup(stream.provider, 20)
  expect(
    (
      await deliver(
        dir,
        terms,
        key,
        0,
        async () => true,
        'test',
        undefined,
        stream,
      )
    )?.amount,
  ).toBe(60000n)
  expect(
    (await deliver(dir, terms, key, 0, async () => true, 'test'))?.amount,
  ).toBe(60000n)
  const m = meter(dir + '/gateway.sqlite', terms)
  expect(m.history()).toHaveLength(1)
  expect(m.status().state).toBe('PROVIDER_ERROR')
  m.close()
  stream.close()
})

for (const id of ['openai', 'nvidia'] as const) {
  test(
    id +
      ' variable-length delivery signs 6 + 25 + 2 tokens across unrelated SSE boundaries',
    async () => {
      const cfg = config(id)
      const parts = Array.from({ length: 33 }, (_, i) => ' ' + String(i))
      const events = [
        parts.slice(0, 9),
        parts.slice(9, 10),
        parts.slice(10),
      ].map((x) => frame(x.join(''), x))
      simulate(cfg, [...events, end, usage(33)], 13)
      const session = await openProviderSSE(cfg, 'test', 80)
      vi.unstubAllGlobals()
      vi.stubEnv('TF_LOCAL', '1')
      const { dir, key, terms } = setup(session.provider, 80)
      try {
        const receipt = await deliver(
          dir,
          terms,
          key,
          0,
          async () => true,
          'test',
          undefined,
          session,
        )
        expect(receipt?.amount).toBe(330000n)
        const db = meter(dir + '/gateway.sqlite', terms)
        const rows = db.history()
        expect(rows.map((b) => b.units)).toEqual([6, 25, 2])
        expect(rows.map((b) => b.output?.cloud?.offset)).toEqual([0, 6, 31])
        expect(rows.map((b) => b.text).join('')).toBe(parts.join(''))
        expect(rows.at(-1)?.output?.cloud?.completionTokens).toBe(33)
        expect(db.status().state).toBe('COMPLETE')
        db.close()
      } finally {
        session.close()
      }
    },
  )
}

const emptyStop = { token: '', bytes: null, logprob: -0.00001 }
function stopped(records: unknown[], reason = 'stop') {
  return {
    choices: [
      {
        index: 0,
        delta: { content: ' blue green' },
        finish_reason: reason,
        logprobs: { content: records },
      },
    ],
  }
}
const visible = [token(' blue'), token(' green')]
test('Nemotron terminal sample reconciles 4 completion tokens but charges only 3 visible tokens', async () => {
  const cfg = config('nvidia')
  simulate(
    cfg,
    [frame('red', ['red']), stopped([...visible, emptyStop]), usage(4)],
    7,
  )
  const stream = await openProviderSSE(cfg, 'test', 8)
  const out = await stream.nextBatch(6, signal())
  expect(out.text).toBe('red blue green')
  expect(outputUnits(out)).toBe(3)
  expect(out.cloud).toMatchObject({
    offset: 0,
    completionTokens: 4,
    emptyStop: true,
  })
  const { dir, key, terms } = setup(stream.provider, 8)
  const m = meter(dir + '/g', terms),
    c = client(dir + '/c', terms, key)
  try {
    const b = m.offer(1, out),
      ack = c.sign(b)
    m.ack(ack)
    expect(m.latest()?.amount).toBe(30000n)
    const tampered = structuredClone(b)
    delete tampered.output!.cloud!.emptyStop
    tampered.output!.cloud!.completionTokens = 3
    expect(() => verify(terms, tampered, ack)).toThrow()
  } finally {
    c.close()
    m.close()
    stream.close()
  }
})
for (const [name, event, total] of [
  ['nonterminal', stopped([emptyStop, ...visible]), 4],
  ['duplicate', stopped([...visible, emptyStop, emptyStop]), 5],
  ['wrong usage', stopped([...visible, emptyStop]), 3],
  ['length cutoff', stopped([...visible, emptyStop], 'length'), 4],
  ['nonempty text', stopped([...visible, { ...emptyStop, token: 'x' }]), 4],
  ['other provider', stopped([...visible, emptyStop]), 4],
] as const) {
  test('rejects empty terminal exception for ' + name, async () => {
    const cfg = config(name === 'other provider' ? 'openai' : 'nvidia')
    simulate(cfg, [frame('red', ['red']), event, usage(total)])
    const stream = await openProviderSSE(cfg, 'test', 8)
    await expect(stream.nextBatch(6, signal())).rejects.toThrow()
  })
}

import {approve,awaitDisplay} from './web/lib/delivery.ts'
import {writeFileSync} from 'node:fs'

test('display approval is scoped, idempotent and closed by stop or timeout',async()=>{
  const dir=mkdtempSync(tmpdir()+'/tf-ack-')
  expect(await awaitDisplay(dir,6,o=>{
    expect(approve(dir,o,randomUUID(),6)).toBe(false)
    expect(approve(dir,o,o.ticket,31)).toBe(false)
    expect(approve(dir,o,o.ticket,6)).toBe(true)
    expect(approve(dir,o,o.ticket,6)).toBe(true)
    writeFileSync(dir+'/cancel','')
    expect(approve(dir,o,o.ticket,6)).toBe(false)
  })).toBe(true)
  expect(await awaitDisplay(dir,31,()=>{throw Error('late offer')})).toBe(false)
  expect(await awaitDisplay(mkdtempSync(tmpdir()+'/tf-timeout-'),6,()=>{},10)).toBe(false)
})

for(const limit of [0,6])test('browser stop freezes NVIDIA voucher at '+limit+' tokens across restart',async()=>{
  const cfg=config('nvidia')
  const parts=Array.from({length:33},(_,i)=>' '+i)
  simulate(cfg,[frame(parts.join(''),parts),end,usage(33)])
  const stream=await openProviderSSE(cfg,'test',80)
  vi.unstubAllGlobals()
  vi.stubEnv('TF_LOCAL','1')
  vi.stubEnv('TF_BROWSER_ACK','1')
  const {dir,key,terms}=setup(stream.provider,80)
  const offers:number[]=[]
  const log=vi.spyOn(console,'log').mockImplementation(line=>{
    if(typeof line!=='string'||!line.startsWith('OFFER '))return
    const o=JSON.parse(line.slice(6))
    offers.push(o.units)
    if(o.units>limit)writeFileSync(dir+'/cancel','')
    expect(approve(dir,o,o.ticket,o.units)).toBe(o.units<=limit)
  })
  try{
    for(const provider of [stream,undefined]){
      const receipt=await deliver(dir,terms,key,0,async()=>true,'test',undefined,provider)
      expect(receipt?.amount??0n).toBe(BigInt(limit)*10000n)
    }
    expect(offers).toEqual(limit?[6,31]:[6])
  }finally{log.mockRestore();stream.close()}
})
