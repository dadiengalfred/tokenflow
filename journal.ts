import {
  TransactionBuilder,
  Networks,
  type Transaction,
  type FeeBumpTransaction,
} from '@stellar/stellar-sdk'
import { server } from './check.ts'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import type { vault } from './vault.ts'

export async function submit(
  v: Pick<ReturnType<typeof vault>,'get'|'put'>,
  name: string,
  prepare: () => Promise<Transaction | FeeBumpTransaction>,
  lose = false,
) {
  if (['close', 'close_start'].includes(name)) {
    const intent = v.get('intent')
    if (!intent) v.put('intent', name)
    else assert.equal(intent, name)
  }
  const previous = v.get(name)
  if(process.env.TF_RECEIPT_ONLY==='1')assert(previous&&v.get(name+'-success'))
  const tx = previous
    ? TransactionBuilder.fromXDR(previous, Networks.TESTNET)
    : await prepare()
  const id = Buffer.from(tx.hash()).toString('hex')
  if (!previous) v.put(name, tx.toXDR())
  function mark(state: string) {
    if (!v.get(name + '-' + state)) v.put(name + '-' + state, id)
    console.log(name, state, id)
  }
  mark('UNKNOWN')
  let r = await server.getTransaction(id)
  if(process.env.TF_RECEIPT_ONLY==='1')assert.equal(r.status,'SUCCESS')
  if (r.status === 'NOT_FOUND') {
    const bounds =
      'timeBounds' in tx ? tx.timeBounds : tx.innerTransaction.timeBounds
    if (
      v.get(name + '-success') ||
      !bounds ||
      BigInt(bounds.maxTime) <= BigInt(Math.floor(Date.now() / 1000))
    ) {
      mark('EXPIRED_OR_PRUNED_UNKNOWN')
      throw Error('UNKNOWN: reconcile original hash only')
    }
    // Only the identical signed envelope can be resubmitted.
    try {
      const sent = await server.sendTransaction(tx)
      if (lose && !previous) {
        console.log('deliberate exit after broadcast, before confirmation')
        process.exit(75)
      }
      assert.equal(sent.hash, id)
      mark('PENDING')
      if (!['PENDING', 'DUPLICATE'].includes(sent.status))
        console.log(name, sent.status)
    } catch {
      console.log(name, 'broadcast outcome unknown')
    }
  }
  for (let i = 0; i < 40 && r.status === 'NOT_FOUND'; i++) {
    await sleep(2000)
    r = await server.getTransaction(id)
  }
  if (r.status !== 'SUCCESS')
    throw Error(
      name + ' ' + (r.status === 'NOT_FOUND' ? 'UNKNOWN' : 'FAILED') + ' ' + id,
    )
  const receipt = {
    id,
    fee: r.resultXdr.feeCharged,
    ledger: r.ledger,
    value: r.returnValue,
  }
  if (!v.get(name + '-success')) v.put(name + '-success', String(r.ledger))
  console.log(name, 'SUCCESS', id, r.ledger, receipt.fee)
  return receipt
}
