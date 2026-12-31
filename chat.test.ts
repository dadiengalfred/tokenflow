import { test, expect, vi, afterEach } from 'vitest'
import { BatchGate } from './web/lib/batchGate.ts'
import { cloudReply } from './web/lib/cloudChat.ts'
import { openTestnetChannel } from './web/lib/liveChannel.ts'

afterEach(() => vi.unstubAllGlobals())
const pause = (ms = 1) => new Promise((done) => setTimeout(done, ms))

function slowGate(limit: number) {
  const batches: number[] = []
  let maxUnsigned = 0
  const gate = new BatchGate(
    limit,
    async (units) => {
      await pause()
      batches.push(units)
      return true
    },
    (n) => (maxUnsigned = Math.max(maxUnsigned, n.received - n.acknowledged)),
  )
  return { gate, batches, maxUnsigned: () => maxUnsigned }
}

test('a fast stream never leaves more than 25 tokens unsigned', async () => {
  const { gate, batches, maxUnsigned } = slowGate(1000)
  for (let total = 1; total <= 200; total++) await gate.receive(total)
  await gate.finish(200)
  expect(maxUnsigned()).toBe(25)
  expect(batches).toEqual([6, 25, 25, 25, 25, 25, 25, 25, 19])
  expect(gate.acknowledged).toBe(200)
})

test('one large jump is signed in batches and stops at the spend cap', async () => {
  const { gate, batches, maxUnsigned } = slowGate(70)
  await gate.finish(500)
  expect(maxUnsigned()).toBe(25)
  expect(batches).toEqual([6, 25, 25, 14])
  expect(gate.received).toBe(70)
  expect(gate.acknowledged).toBe(70)
})

test('stopping while a voucher is signed leaves that batch unpaid', async () => {
  let release = (_: boolean) => {}
  const sign = vi.fn(() => new Promise<boolean>((done) => (release = done)))
  const gate = new BatchGate(1000, sign)
  await gate.receive(25)
  const blocked = gate.receive(40)
  await pause()
  expect(gate.received).toBe(25)
  gate.stop()
  release(false)
  await blocked
  await gate.finish(40)
  expect(sign).toHaveBeenCalledTimes(1)
  expect(gate.received).toBe(25)
  expect(gate.acknowledged).toBe(0)
})

test('a failed signature stops the stream and later batches', async () => {
  const sign = vi.fn(async () => {
    throw Error('ack')
  })
  const gate = new BatchGate(1000, sign)
  await expect(gate.receive(100)).rejects.toThrow('ack')
  await expect(gate.finish(100)).rejects.toThrow('ack')
  expect(sign).toHaveBeenCalledTimes(1)
  expect(gate.received).toBeLessThanOrEqual(25)
  expect(gate.acknowledged).toBe(0)
})

const lines = (events: object[]) =>
  events.map((e) => JSON.stringify(e) + '\n').join('')

test('the cloud reader holds text back until the caller is ready', async () => {
  vi.stubGlobal('fetch', async () =>
    new Response(lines([{ received: 1, text: 'a' }, { received: 2, text: 'b' }, { done: true }])),
  )
  const seen: string[] = []
  let release = () => {}
  const reply = cloudReply(
    [{ role: 'user', content: 'hi' }],
    new AbortController().signal,
    (text) => void seen.push(text),
    (u) => (u.received === 2 ? new Promise<void>((done) => (release = done)) : undefined),
  )
  await pause(20)
  expect(seen).toEqual(['a'])
  release()
  await reply
  expect(seen).toEqual(['a', 'b'])
})

test('the cloud reader closes the stream when the caller fails', async () => {
  const cancel = vi.fn()
  vi.stubGlobal('fetch', async () =>
    new Response(
      new ReadableStream({
        start: (c) => c.enqueue(new TextEncoder().encode(lines([{ received: 1, text: 'a' }]))),
        cancel,
      }),
    ),
  )
  await expect(
    cloudReply([{ role: 'user', content: 'hi' }], new AbortController().signal, () => {}, async () => {
      throw Error('ack')
    }),
  ).rejects.toThrow('ack')
  await vi.waitFor(() => expect(cancel).toHaveBeenCalled())
})

test('opening a channel cannot be aborted, so its deposit can always be settled', async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ channel: 'C' }))
  vi.stubGlobal('fetch', fetch)
  const wallet = { buyerSecret: 'b', buyerPublic: 'B', merchantSecret: 'm', merchantPublic: 'M' }
  await expect(openTestnetChannel(wallet, '1.000')).resolves.toEqual({ channel: 'C' })
  expect(fetch.mock.calls[0][1].signal).toBeUndefined()
})
