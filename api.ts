import {firstBatch,maxBatch} from './web/lib/protocol.ts'
import {verifier} from './boundary.ts'
import { generate, reconstruct, reconstructCloud, type CloudStreamSession } from './model.ts'
import { existsSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { meter, client, type Terms, type Ack, type Batch } from './meter.ts'
import type { Keypair } from '@stellar/stellar-sdk'

export async function listen(m: ReturnType<typeof meter>, t: Terms, prepared?:ReturnType<typeof verifier>) {
  const worker=await (prepared??verifier())
  const secret = randomUUID()
  const prefix = '/v1/requests/' + encodeURIComponent(t.request)
  const server = createServer(async (req, res) => {
    function reply(code: number, value: unknown) {
      res.writeHead(code, { 'content-type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    if (req.headers['x-session'] !== secret) return reply(403, 'unauthorized')
    try {
      const u = new URL(req.url!, 'http://localhost')
      const i = Number(u.searchParams.get('index'))
      if (req.method === 'GET' && u.pathname === prefix + '/status')
        return reply(200, m.status())
      if (req.method === 'POST' && u.pathname === prefix + '/stop')
        return reply(200, m.stop())
      if (req.method === 'GET' && u.pathname === prefix + '/batch') {
        const b = m.offer(i)
        res.on('close', () => {
          if (!res.writableFinished && m.status().i < i) m.stop('DISCONNECTED')
        })
        const body = Buffer.from(JSON.stringify(b)),
          split = body.indexOf('"text":"') + 12
        res.writeHead(200, { 'content-type': 'application/json' })
        res.write(body.slice(0, split))
        if(process.env.TF_LOCAL!=='1')await sleep(40)
        if (!res.destroyed) res.end(body.slice(split))
        return
      }
      if (req.method === 'POST' && u.pathname === prefix + '/ack') {
        if (!req.headers.authorization) {
          res.setHeader('www-authenticate', m.challenge(i))
          return reply(402, 'voucher required')
        }
        assert(
          req.headers['x-binding'] &&
            typeof req.headers['x-binding'] === 'string',
        )
        const ack={index:i,binding:req.headers['x-binding'],authorization:req.headers.authorization}
        const batch=m.history()[i-1]
        assert((await worker.ask({op:'verify',terms:t,batch,ack})).valid)
        return reply(
          200,
          m.ack({
            index: i,
            binding: req.headers['x-binding'],
            authorization: req.headers.authorization,
          }),
        )
      }
      reply(404, 'missing')
    } catch {
      if (!res.headersSent) reply(409, 'rejected')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert(addr && typeof addr === 'object')
  const call = (path: string, i = 0, a?: Ack) =>
    fetch(
      'http://127.0.0.1:' + addr.port + prefix + '/' + path + '?index=' + i,
      {
        method: path === 'ack' || path === 'stop' ? 'POST' : 'GET',
        headers: {
          'x-session': secret,
          ...(a
            ? { authorization: a.authorization, 'x-binding': a.binding }
            : {}),
        },
      },
    )
  return {
    call,
    close: async () => {
      const done = once(server, 'close')
      worker.close();server.close()
      server.closeAllConnections()
      await done
    },
  }
}
export async function deliver(
  dir: string,
  t: Terms,
  key: Keypair,
  interrupt: number,
  guard: () => Promise<boolean>,
  prompt?: string,
  prepared?:ReturnType<typeof verifier>,
  cloudStream?: CloudStreamSession | null,
) {
  const m = meter(dir + '/gateway.sqlite', t),
    c = client(dir + '/client.sqlite', t, key)
  const api = await listen(m, t, prepared)
  async function submit(a: Ack) {
    const r = await api.call('ack', a.index, a)
    assert.equal(r.status, 200)
    return await r.json()
  }
  try {
    const cancelled = () => existsSync(dir + '/cancel')
    const pending = c.pending(m.status())
    if (pending && m.status().state === 'ACTIVE') {
      if (await guard()) await submit(pending)
      else m.stop('CLOSING')
    }
    while (m.status().state === 'ACTIVE') {
      if (!(await guard())) {
        m.stop('CLOSING')
        break
      }
      const i = m.status().i + 1
      if (cancelled()) {
        m.stop('CANCELLED')
        break
      }
      if (t.inference) {
        const history = m.history()
        if (history.length < i) {
          const prior = history.flatMap((b) => b.output!.ids)
          const ctl = new AbortController()
          const timer = setInterval(() => {
            if (cancelled()) ctl.abort()
          }, 50)
          try {
            const batchMax = Math.min(
              process.env.TF_LOCAL === '1' && !prior.length && t.count === 41
                ? firstBatch
                : maxBatch,
              t.limit - prior.length,
            )
            const out = cloudStream
              ? await cloudStream.nextBatch(batchMax, ctl.signal)
              : await generate(prompt!, prior, batchMax, ctl.signal)
            if (!out.ids.length) {
              m.stop('EOF')
              break
            }
            m.offer(i, out);console.log('GENERATED '+(prior.length+out.ids.length))
          } catch (e) {
            console.log(
              'generation stopped',
              e instanceof Error ? e.name : 'error',
            )
            m.stop(cancelled() ? 'CANCELLED' : 'PROVIDER_ERROR')
            break
          } finally {
            clearInterval(timer)
          }
        }
      }
      const r = await api.call('batch', i)
      assert.equal(r.status, 200)
      if (interrupt === i) {
        const reader = r.body!.getReader()
        const first = await reader.read()
        assert(!first.done)
        await reader.cancel()
        await sleep(100)
        m.stop('DISCONNECTED')
        console.log(
          'interrupted response',
          i,
          'partial bytes',
          first.value.length,
          m.status(),
        )
        break
      }
      const b = (await r.json()) as Batch
      if (process.env.TF_LOCAL === '1' && b.output) {
        const { pieces, ids } = b.output
        assert(pieces?.join('') === b.text && pieces.length === ids.length)
        for (const [j, text] of pieces.entries()) {
          if (cancelled()) break
          console.log(
            'FRAME ' +
              JSON.stringify({
                text,
                n: Number(BigInt(b.previous) / 10000n) + j + 1,
              }),
          )
          await new Promise<void>(resolve=>setImmediate(resolve))
        }
        if (cancelled()) {
          m.stop('CANCELLED')
          break
        }
      }
      if (process.env.TF_LOCAL === '1' && !b.output)
        console.log(
          'FRAME ' +
            JSON.stringify({ text: b.text, n: Number(b.amount) / 10000 }),
        )
      console.log('AWAITING');const payment = await api.call('ack', i)
      assert.equal(payment.status, 402)
      assert.equal(payment.headers.get('www-authenticate'), b.challenge)
      if (!(await guard())) {
        m.stop('CLOSING')
        break
      }
      if (b.output) {
        if (t.inference?.tokenizer.startsWith('cloud:')) {
          reconstructCloud(b.output.ids, b.output.pieces ?? [], b.text)
        } else {
          await reconstruct(b.output.ids, b.text)
        }
      }
      if (cancelled()) {
        m.stop('CANCELLED')
        break
      }
      const a = c.sign(b)
      console.log('SIGNED ' + b.amount)
      const receipt = await submit(a)
      assert.deepEqual(receipt, {
        index: i,
        digest: b.digest,
        amount: b.amount,
      })
      if (i === 1 && process.env.TF_LOCAL!=='1') assert.deepEqual(await submit(a), receipt)
      console.log('ACK ' + b.amount)
      console.log('accepted', receipt, 'duplicate checked', i === 1 && process.env.TF_LOCAL!=='1')
    }
    console.log('frozen', m.status())
    return m.latest()
  } finally {
    await api.close()
    m.close()
    c.close()
  }
}
