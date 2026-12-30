import { vault } from './vault.ts'
import { meter, client } from './meter.ts'
import { StrKey } from '@stellar/stellar-sdk'
import assert from 'node:assert/strict'
const v = vault(process.argv[2])
const terms = {
  session: v.id,
  request: 'restart',
  channel: StrKey.encodeContract(Buffer.alloc(32, 7)),
  recipient: v.merchant.publicKey(),
  token: 'fixture',
  signer: v.key.publicKey(),
  limit: 75,
  count: 3,
}
const c = client(v.dir + '/c.sqlite', terms, v.key),
  m = meter(v.dir + '/g.sqlite', terms)
switch (process.argv[3]) {
  case 'before':
    c.sign(m.offer(1))
    process.exit(73)
  case 'after':
    assert.equal(m.status().i, 0)
    m.ack(c.pending(m.status())!)
    process.exit(74)
  case 'recover':
    assert.equal(c.pending(m.status()), undefined)
    assert.equal(m.status().total, '250000')
    m.ack(c.sign(m.offer(2)))
    m.stop()
    assert.equal(m.latest()?.amount, 500000n)
    console.log('recovered exactly two')
    break
  default:
    throw Error('stage')
}
