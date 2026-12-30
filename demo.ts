import {
  Keypair,
  Address,
  Networks,
  Operation,
  TransactionBuilder,
  Contract,
  rpc,
  hash,
  nativeToScVal as val,
  scValToNative,
  StrKey,
  Asset,
  xdr,
} from '@stellar/stellar-sdk'
import { vault } from './vault.ts'
import { inspect, server } from './check.ts'
import { getInstanceStorageValue } from './vendor/dist/shared/getInstanceStorageValue.js'
import { close } from '@stellar/mpp/channel/server'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { quote, deposit, commitment, amountVal, gateway } from './rail.ts'

const url = 'https://soroban-testnet.stellar.org'

const networkPassphrase = Networks.TESTNET
const { buyer, merchant, key, get, put } = vault()
const from = buyer.publicKey(),
  to = merchant.publicKey(),
  token = Asset.native().contractId(networkPassphrase)
const wasm = readFileSync('channel.wasm'),
  wasmHash = Buffer.from(hash(wasm))
const address = (s: string) => new Address(s).toScVal()
const build = async (op: xdr.Operation) =>
  new TransactionBuilder(await server.getAccount(from), {
    fee: '1000',
    networkPassphrase,
  })
    .addOperation(op)
    .setTimeout(120)
    .build()
async function confirm(id: string) {
  console.log('transaction', id)
  for (let i = 0; i < 45; i++) {
    const r = await server.getTransaction(id)
    if (r.status === 'NOT_FOUND') {
      await sleep(2000)
      continue
    }
    assert.equal(r.status, 'SUCCESS')
    const fee = BigInt(r.resultXdr.feeCharged.toString())
    console.log(r.status, r.ledger, 'fee', fee)
    return { fee, ledger: r.ledger, value: r.returnValue! }
  }
  throw Error('UNKNOWN')
}
async function send(op: xdr.Operation) {
  const tx = await server.prepareTransaction(await build(op))
  tx.sign(buyer)
  console.log('submitting', Buffer.from(tx.hash()).toString('hex'))
  const result = await server.sendTransaction(tx)
  assert.equal(result.status, 'PENDING')
  return confirm(result.hash)
}
async function balances() {
  const r = await server.getLedgerEntries(
    ...[from, to].map((s) =>
      xdr.LedgerKey.account(
        new xdr.LedgerKeyAccount({
          accountId: Keypair.fromPublicKey(s).xdrPublicKey(),
        }),
      ),
    ),
  )
  const values = new Map(
    r.entries.map((e) => {
      const a = xdr.expectUnionVariant(e.val, 'account').account
      return [
        StrKey.encodeEd25519PublicKey(
          xdr
            .expectUnionVariant(a.accountId, 'publicKeyTypeEd25519')
            .ed25519.toBytes(),
        ),
        BigInt(a.balance.toString()),
      ]
    }),
  )
  const b = {
    ledger: r.latestLedger,
    buyer: values.get(from)!,
    merchant: values.get(to)!,
  }
  console.log(b)
  return b
}
async function run() {
  assert.equal(
    wasmHash.toString('hex'),
    readFileSync('channel.sha256', 'utf8').split(' ')[0],
  )
  const network = await server.getNetwork()
  assert.equal(network.passphrase, networkPassphrase)
  console.log(new Date().toISOString(), network, {
    from,
    to,
    token,
    key: key.publicKey(),
    wasm: wasmHash.toString('hex'),
  })
  for (const id of [from, to]) {
    const r = await fetch('https://friendbot.stellar.org/?addr=' + id, {
      signal: AbortSignal.timeout(60000),
    })
    if (!r.ok)
      throw Error(
        'Friendbot ' + r.status + ' ' + (await r.text()).slice(0, 200),
      )
  }
  await sleep(5000)
  const before = await balances()
  console.log('upload')
  const upload = await send(Operation.uploadContractWasm({ wasm }))
  assert.deepEqual(Buffer.from(scValToNative(upload.value)), wasmHash)
  console.log('open')
  const open = await send(
    Operation.createCustomContract({
      address: new Address(from),
      wasmHash,
      constructorArgs: [
        address(token),
        address(from),
        val(key.rawPublicKey()),
        address(to),
        amountVal(deposit),
        val(17280, { type: 'u32' }),
      ],
    }),
  )
  const channel = Address.fromScVal(open.value).toString()
  console.log(channel)
  assert.deepEqual(
    Buffer.from(hash(await server.getContractWasmByContractId(channel))),
    wasmHash,
  )
  const state = () => inspect(channel)
  const stored = await getInstanceStorageValue(
    server,
    channel,
    30000,
    'CommitmentKey',
  )
  assert.deepEqual(
    Buffer.from(scValToNative(stored!)),
    Buffer.from(key.rawPublicKey()),
  )
  const initial = await state()
  assert(
    initial.from === from &&
      initial.to === to &&
      initial.token === token &&
      initial.balance === deposit &&
      initial.withdrawn === 0n &&
      initial.closeEffectiveAtLedger === null &&
      initial.refundWaitingPeriod === 17280,
  )
  const funded = await balances()
  assert.equal(before.buyer - funded.buyer, deposit + upload.fee + open.fee)
  assert.equal(before.merchant, funded.merchant)
  const amount = quote(0n, 300n)
  const sim = await server.simulateTransaction(
    await build(
      new Contract(channel).call('prepare_commitment', amountVal(amount)),
    ),
  )
  if (!rpc.Api.isSimulationSuccess(sim)) throw Error('simulation failed')
  const bytes = commitment(channel, amount)
  assert.deepEqual(Buffer.from(scValToNative(sim.result!.retval)), bytes)
  const request = {
    id: 'fixture',
    units: '300',
    amount: String(amount),
    sig: Buffer.from(key.sign(bytes)).toString('hex'),
  }
  console.log('matched prepare_commitment', bytes.toString('base64'), request)
  put('voucher', JSON.stringify({ channel, request }))
  const api = await gateway(channel, key.publicKey())
  let accepted
  try {
    await api.post({ ...request, sig: '00'.repeat(64) }, 403, 'signature', 0n)
    await api.post(request, 200, 'accepted', amount)
    await api.post(request, 200, 'cached', amount)
    await api.post({ ...request, units: '301' }, 409, 'conflict', amount)
    await api.post({ ...request, id: 'replay' }, 409, 'stale', amount)
    await api.post(
      { id: 'excess', units: '701', amount: '10010000' },
      422,
      'budget',
      amount,
    )
  } finally {
    accepted = await api.freeze()
  }
  console.log('close')
  const result = await confirm(
    await close({
      channel,
      ...accepted,
      feePayer: { envelopeSigner: merchant },
      network: 'stellar:testnet',
      pollMaxAttempts: 45,
      pollTimeoutMs: 90000,
    }),
  )
  const final = await state()
  console.log(final)
  const after = await balances()
  const payout = after.merchant - funded.merchant + result.fee,
    refund = after.buyer - funded.buyer
  console.log({ payout, refund })
  if (final.balance > 0n) throw Error('REFUND_PENDING')
  assert.equal(final.closeEffectiveAtLedger, result.ledger)
  assert.equal(final.balance, 0n)
  assert.equal(payout, amount)
  assert.equal(refund, deposit - amount)
  console.log('VERIFIED')
}
run().catch((e) => {
  console.error(
    'NO-GO',
    String(e).slice(0, 600),
    e.stack?.split('\n').filter((s: string) => s.includes('demo.ts')),
  )
  process.exitCode = 1
})
