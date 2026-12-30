import { server } from './check.ts'
import { Networks, Asset, StrKey, scValToNative } from '@stellar/stellar-sdk'
import assert from 'node:assert/strict'
export async function transfers(id: string) {
  const r = await server.getTransaction(id)
  assert.equal(r.status, 'SUCCESS')
  const result = []
  for (const e of r.events.contractEventsXdr.flat()) {
    if (
      !e.contractId ||
      StrKey.encodeContract(e.contractId.toBytes()) !==
        Asset.native().contractId(Networks.TESTNET)
    )
      continue
    const body = e.body.v0
    const [name, a, b] = body.topics.map((t) => scValToNative(t))
    if (name === 'transfer') result.push([a, b, scValToNative(body.data)])
  }
  console.log('native transfers', result)
  return result
}
