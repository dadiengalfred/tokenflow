import {
  Address,
  hash,
  Networks,
  nativeToScVal as val,
  xdr,
  Keypair,
} from '@stellar/stellar-sdk'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import assert from 'node:assert/strict'

import {deposit,unitPrice} from './web/lib/protocol.ts'
export {deposit}
export function quote(previous: bigint, units: bigint) {
  const next = previous + units * unitPrice
  if (previous < 0n || units <= 0n || next > deposit) throw Error('budget')
  return next
}
export const amountVal = (n: bigint) => val(n, { type: 'i128' })
export function commitment(
  channel: string,
  amount: bigint,
  network: string = Networks.TESTNET,
) {
  const fields = {
    amount: amountVal(amount),
    channel: new Address(channel).toScVal(),
    domain: xdr.ScVal.scvSymbol('chancmmt'),
    network: xdr.ScVal.scvBytes(hash(Buffer.from(network))),
  }
  return Buffer.from(
    xdr.ScVal.scvMap(
      Object.entries(fields).map(
        ([k, v]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: v }),
      ),
    ).toXdr(),
  )
}

// Single-use local harness. Only public commitment key reaches the verifier.
export async function gateway(channel: string, publicKey: string) {
  const verifier = Keypair.fromPublicKey(publicKey)
  const token = randomUUID()
  let total = 0n,
    signature = Buffer.alloc(0) as Buffer
  const seen = new Map<string, string>()
  const server = createServer(async (req, res) => {
    function reply(status: number, result: string) {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ result, total: String(total) }))
    }
    if (
      req.method !== 'POST' ||
      req.url !== '/voucher' ||
      req.headers.authorization !== token
    )
      return reply(403, 'unauthorized')
    try {
      let raw = ''
      for await (const part of req) {
        raw += part
        if (raw.length > 1024) throw Error()
      }
      const { id, units, amount, sig } = JSON.parse(raw)
      if (
        typeof id !== 'string' ||
        typeof units !== 'string' ||
        !/^\d{1,12}$/.test(units)
      )
        throw Error()
      if (seen.has(id))
        return reply(
          seen.get(id) === raw ? 200 : 409,
          seen.get(id) === raw ? 'cached' : 'conflict',
        )
      let next
      try {
        next = quote(total, BigInt(units))
      } catch {
        return reply(422, 'budget')
      }
      if (String(next) !== amount) return reply(409, 'stale')
      if (
        typeof sig !== 'string' ||
        !/^[0-9a-f]{128}$/.test(sig) ||
        !verifier.verify(commitment(channel, next), Buffer.from(sig, 'hex'))
      )
        return reply(403, 'signature')
      seen.set(id, raw)
      total = next
      signature = Buffer.from(sig, 'hex')
      reply(200, 'accepted')
    } catch {
      reply(400, 'invalid')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert(addr && typeof addr === 'object')
  return {
    async post(body: object, status: number, result: string, expected: bigint) {
      const r = await fetch('http://127.0.0.1:' + addr.port + '/voucher', {
        method: 'POST',
        headers: { authorization: token },
        body: JSON.stringify(body),
      })
      const receipt = await r.json()
      console.log(r.status, receipt)
      assert.equal(r.status, status)
      assert.deepEqual(receipt, { result, total: String(expected) })
    },
    async freeze() {
      server.close()
      await once(server, 'close')
      return { amount: total, signature }
    },
  }
}
